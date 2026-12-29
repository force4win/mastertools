import { getUserBySessionToken, SESSION_COOKIE } from '../auth.js';

export function requireAuth(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  const user = getUserBySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  req.user = user;
  next();
}

export function optionalAuth(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  req.user = getUserBySessionToken(token) || null;
  next();
}

export function requireAdmin(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  const user = getUserBySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  if (!user.isAdmin) {
    return res.status(403).json({ error: 'Solo administradores' });
  }
  req.user = user;
  next();
}
