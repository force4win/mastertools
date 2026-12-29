import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getDb } from './db.js';

const SESSION_COOKIE = 'pt_session';
const SESSION_DAYS = 30;
const BCRYPT_COST = 12;
const ADMIN_EMAIL = 'root';
const ADMIN_PASSWORD = 'root';

export { SESSION_COOKIE, ADMIN_EMAIL };

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password) {
  return bcrypt.hashSync(password, BCRYPT_COST);
}

export function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

export function createSession(userId, userAgent = '') {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('base64url');
  const id = sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, expires_at, user_agent)
    VALUES (?, ?, ?, ?)
  `).run(id, userId, expiresAt, String(userAgent).slice(0, 200));

  return { token, expiresAt };
}

export function destroySession(token) {
  if (!token) return false;
  const info = getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
  return info.changes > 0;
}

export function getUserBySessionToken(token) {
  if (!token) return null;
  const db = getDb();
  const id = sha256(token);
  const row = db.prepare(`
    SELECT u.id, u.email, u.display_name, u.created_at, u.is_admin, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `).get(id);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name || '',
    isAdmin: row.is_admin === 1,
    createdAt: row.created_at
  };
}

export function findUserByEmail(email) {
  return getDb().prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase().trim());
}

export function findUserById(id) {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(String(id));
}

export function listUsers() {
  return getDb().prepare(`
    SELECT id, email, display_name, is_admin, created_at, updated_at
    FROM users
    ORDER BY is_admin DESC, email COLLATE NOCASE
  `).all();
}

export function createUser({ email, password, displayName, isAdmin = false }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const normalizedEmail = String(email).toLowerCase().trim();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, display_name, is_admin)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, normalizedEmail, hashPassword(password), displayName || null, isAdmin ? 1 : 0);

  return {
    id,
    email: normalizedEmail,
    displayName: displayName || '',
    isAdmin: !!isAdmin,
    createdAt: new Date().toISOString()
  };
}

/** Cambia la contraseña de un usuario (validando la actual). */
export function changeUserPassword(userId, currentPassword, newPassword) {
  const db = getDb();
  const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId);
  if (!row) return { ok: false, error: 'Usuario no encontrado' };
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return { ok: false, error: 'La contraseña actual es incorrecta' };
  }
  db.prepare(`
    UPDATE users
    SET password_hash = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(hashPassword(newPassword), userId);
  return { ok: true };
}

/** Asigna una contraseña a un usuario sin validar la actual (reset admin). */
export function setUserPassword(userId, newPassword) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM users WHERE id = ?').get(String(userId));
  if (!row) return { ok: false, error: 'Usuario no encontrado' };
  db.prepare(`
    UPDATE users
    SET password_hash = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(hashPassword(newPassword), userId);
  return { ok: true };
}

/** Crea el usuario admin root/root si no existe y lo marca como admin. */
export function ensureAdmin() {
  const db = getDb();
  const existing = findUserByEmail(ADMIN_EMAIL);
  if (existing) {
    if (existing.is_admin !== 1) {
      db.prepare('UPDATE users SET is_admin = 1, updated_at = datetime(\'now\') WHERE id = ?').run(existing.id);
    }
    return existing;
  }

  const user = createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    displayName: 'Administrador',
    isAdmin: true
  });
  return user;
}

export function purgeExpiredSessions() {
  getDb().prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
}

export function sessionCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000
  };
}
