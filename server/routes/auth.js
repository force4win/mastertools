import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  createSession,
  createUser,
  changeUserPassword,
  destroySession,
  findUserByEmail,
  sessionCookieOptions,
  verifyPassword,
  SESSION_COOKIE
} from '../auth.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Intenta de nuevo en unos minutos.' }
});

const registerSchema = z.object({
  // Acepta email o usuario tipo "root"
  email: z.string().trim().min(3, 'Usuario o email demasiado corto').max(254),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(128),
  displayName: z.string().trim().max(80).optional()
});

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Usuario o email requerido').max(254),
  password: z.string().min(1, 'Contraseña requerida').max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Contraseña actual requerida').max(128),
  newPassword: z.string().min(8, 'La contraseña nueva debe tener al menos 8 caracteres').max(128)
});

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName || '',
    isAdmin: !!user.isAdmin
  };
}

function setSessionCookie(res, token, expiresAt) {
  res.cookie(SESSION_COOKIE, token, {
    ...sessionCookieOptions(),
    expires: new Date(expiresAt)
  });
}

router.post('/register', authLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' });
  }

  const { email, password, displayName } = parsed.data;

  if (findUserByEmail(email)) {
    return res.status(409).json({ error: 'Ya existe una cuenta con ese email' });
  }

  const user = createUser({ email, password, displayName });
  const { token, expiresAt } = createSession(user.id, req.get('user-agent') || '');
  setSessionCookie(res, token, expiresAt);

  res.status(201).json({ user: publicUser(user) });
});

router.post('/login', authLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' });
  }

  const { email, password } = parsed.data;
  const row = findUserByEmail(email);

  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Email o contraseña incorrectos' });
  }

  const { token, expiresAt } = createSession(row.id, req.get('user-agent') || '');
  setSessionCookie(res, token, expiresAt);

  res.json({
    user: {
      id: row.id,
      email: row.email,
      displayName: row.display_name || '',
      isAdmin: row.is_admin === 1
    }
  });
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  destroySession(token);
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.post('/change-password', authLimiter, requireAuth, (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' });
  }

  const { currentPassword, newPassword } = parsed.data;
  const result = changeUserPassword(req.user.id, currentPassword, newPassword);

  if (!result.ok) {
    return res.status(400).json({ error: result.error || 'No se pudo cambiar la contraseña' });
  }

  res.json({ ok: true, message: 'Contraseña actualizada' });
});

export default router;
