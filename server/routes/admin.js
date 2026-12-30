import { Router } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { backupTo, getDbPath, restoreFrom } from '../db.js';
import { listUsers, setUserPassword } from '../auth.js';
import { requireAdmin } from '../middleware/requireAuth.js';

const router = Router();

const SQLITE_MAGIC = 'SQLite format 3';

function backupFilename() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `pockettools-backup-${stamp}.db`;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function extractBackupToken(req) {
  const auth = req.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match) return match[1].trim();
  const header = req.get('x-backup-token');
  return header ? header.trim() : null;
}

/** Acepta sesión admin (cookie) o token `BACKUP_TOKEN` (Bearer / X-Backup-Token). */
function requireAdminOrBackupToken(req, res, next) {
  const expected = process.env.BACKUP_TOKEN;
  const provided = extractBackupToken(req);
  if (expected && provided && safeEqual(provided, expected)) {
    req.user = { id: 'backup-token', email: 'backup-token', isAdmin: true };
    return next();
  }
  return requireAdmin(req, res, next);
}

/** Descarga un .db consistente de toda la base (GET y POST). */
async function downloadBackup(_req, res) {
  try {
    const dest = path.join(os.tmpdir(), `pt-backup-${Date.now()}.db`);
    await backupTo(dest);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${backupFilename()}"`);

    const stream = fs.createReadStream(dest);
    stream.on('error', () => {
      try { fs.rmSync(dest, { force: true }); } catch { /* ignore */ }
      if (!res.headersSent) res.status(500).json({ error: 'No se pudo leer el backup' });
    });
    stream.on('close', () => {
      try { fs.rmSync(dest, { force: true }); } catch { /* ignore */ }
    });
    stream.pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'No se pudo generar el backup', detail: String(err.message || err) });
  }
}

/**
 * POST /api/admin/backup — descarga on-demand (pensado para curl).
 * Auth: Authorization: Bearer <BACKUP_TOKEN>  |  X-Backup-Token: <BACKUP_TOKEN>
 *   o sesión de admin (cookie).
 */
router.post('/backup', requireAdminOrBackupToken, downloadBackup);

/** GET /api/admin/backup — descarga un .db consistente de toda la base. */
router.get('/backup', requireAdminOrBackupToken, downloadBackup);

router.use(requireAdmin);

/**
 * POST /api/admin/restore
 * Body: binario de un .db SQLite (Content-Type: application/octet-stream)
 * o JSON { "dataBase64": "..." }
 */
router.post('/restore',
  express.raw({ type: ['application/octet-stream', 'application/x-sqlite3', 'application/vnd.sqlite3'], limit: '100mb' }),
  (req, res) => {
    (async () => {
      try {
        let buffer = null;

        if (Buffer.isBuffer(req.body) && req.body.length) {
          buffer = req.body;
        } else if (req.body && typeof req.body.dataBase64 === 'string') {
          buffer = Buffer.from(req.body.dataBase64, 'base64');
        } else if (req.body && typeof req.body.data === 'string') {
          buffer = Buffer.from(req.body.data, 'base64');
        }

        if (!buffer || buffer.length < 100) {
          return res.status(400).json({ error: 'Archivo vacío o inválido' });
        }
        if (buffer.length > 100 * 1024 * 1024) {
          return res.status(413).json({ error: 'El backup supera los 100 MB' });
        }

        const magic = buffer.subarray(0, 15).toString('latin1');
        if (magic !== SQLITE_MAGIC) {
          return res.status(400).json({ error: 'El archivo no es una base SQLite válida' });
        }

        const tmp = path.join(os.tmpdir(), `pt-restore-${Date.now()}.db`);
        fs.writeFileSync(tmp, buffer);

        const { backupPath } = restoreFrom(tmp);
        try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }

        res.json({
          ok: true,
          message: 'Base de datos restaurada',
          previousBackup: path.basename(backupPath),
          dbPath: getDbPath()
        });
      } catch (err) {
        res.status(500).json({ error: 'No se pudo restaurar', detail: String(err.message || err) });
      }
    })();
  });

/** GET /api/admin/info — estado de la base (admin). */
router.get('/info', (_req, res) => {
  res.json({
    dbPath: getDbPath(),
    dbSizeBytes: fs.existsSync(getDbPath()) ? fs.statSync(getDbPath()).size : 0
  });
});

/** GET /api/admin/users — lista de usuarios (admin). */
router.get('/users', (_req, res) => {
  const users = listUsers().map((u) => ({
    id: u.id,
    email: u.email,
    displayName: u.display_name || '',
    isAdmin: u.is_admin === 1,
    createdAt: u.created_at,
    updatedAt: u.updated_at
  }));
  res.json({ users });
});

const setPasswordSchema = z.object({
  password: z.string()
});

/** POST /api/admin/users/:id/password — asigna contraseña a cualquier usuario (admin). */
router.post('/users/:id/password', (req, res) => {
  const parsed = setPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' });
  }

  const result = setUserPassword(req.params.id, parsed.data.password);
  if (!result.ok) {
    return res.status(404).json({ error: result.error || 'No se pudo actualizar la contraseña' });
  }

  res.json({ ok: true, message: 'Contraseña actualizada' });
});

export default router;
