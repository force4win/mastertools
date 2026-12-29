import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = path.resolve(process.env.DATABASE_PATH || './data/pockettools.db');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

function applySchema(conn) {
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  conn.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name  TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS user_data (
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key        TEXT NOT NULL,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, key)
    );
  `);

  const cols = conn.prepare(`PRAGMA table_info(users)`).all();
  if (!cols.some((c) => c.name === 'is_admin')) {
    conn.exec(`ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0`);
  }
}

function openDatabase() {
  const conn = new Database(dbPath);
  applySchema(conn);
  return conn;
}

let db = openDatabase();

/** API canónica de acceso a la conexión (admite reopen tras restore). */
export function getDb() {
  return db;
}

export function getDbPath() {
  return dbPath;
}

export function healthCheck() {
  const row = db.prepare('SELECT 1 AS ok').get();
  return row?.ok === 1;
}

/** Checkpoint + copia consistente del archivo SQLite a `destPath`. */
export async function backupTo(destPath) {
  db.pragma('wal_checkpoint(TRUNCATE)');
  await db.backup(destPath);
  return destPath;
}

/**
 * Restaura la base desde un archivo SQLite válido.
 * Devuelve la ruta de la copia de seguridad previa.
 */
export function restoreFrom(srcPath) {
  const fd = fs.openSync(srcPath, 'r');
  try {
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    if (!buf.toString('latin1').startsWith('SQLite format 3')) {
      throw new Error('El archivo no es una base SQLite válida');
    }
  } finally {
    fs.closeSync(fd);
  }

  const probe = new Database(srcPath, { readonly: true, fileMustExist: true });
  try {
    probe.prepare('SELECT count(*) AS n FROM sqlite_master').get();
  } finally {
    probe.close();
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bakPath = `${dbPath}.bak-${stamp}`;

  try { db.close(); } catch { /* ignore */ }

  try {
    if (fs.existsSync(dbPath)) {
      fs.copyFileSync(dbPath, bakPath);
    }
    for (const suffix of ['-wal', '-shm']) {
      const p = dbPath + suffix;
      if (fs.existsSync(p)) fs.rmSync(p);
    }
    fs.copyFileSync(srcPath, dbPath);
  } catch (err) {
    db = openDatabase();
    throw err;
  }

  db = openDatabase();
  return { backupPath: bakPath };
}

export function closeDatabase() {
  try { db.close(); } catch { /* ignore */ }
}
