import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { healthCheck, closeDatabase } from './db.js';
import { purgeExpiredSessions, ensureAdmin } from './auth.js';
import authRoutes from './routes/auth.js';
import dataRoutes from './routes/data.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
// 0.0.0.0 → accesible desde el celular en la misma red Wi-Fi
const HOST = process.env.HOST || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

app.use(helmet({
  contentSecurityPolicy: {
    // useDefaults: false → NO hereda upgrade-insecure-requests (que fuerza HTTPS
    // y rompe la app al abrirla por http://IP-en-LAN).
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https:', 'http:'],
      fontSrc: ["'self'", 'https:', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"]
    }
  },
  referrerPolicy: { policy: 'no-referrer' },
  // Estos headers exigen un origen "trustworthy" (HTTPS o localhost).
  // Con http://192.168.x.x Chrome los ignora o provoca avisos/errores.
  crossOriginOpenerPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  originAgentCluster: false,
  // HSTS solo tiene sentido detrás de HTTPS real
  hsts: false
}));

if (isProd) {
  app.disable('x-powered-by');
}

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

app.get('/health', (_req, res) => {
  try {
    const ok = healthCheck();
    if (!ok) return res.status(503).json({ ok: false, db: 'down' });
    res.json({ ok: true, db: 'up' });
  } catch (err) {
    res.status(503).json({ ok: false, db: 'error', error: String(err.message || err) });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/admin', adminRoutes);

app.use(express.static(DOCS, {
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (/\.(css|js)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  }
}));

app.use((req, res) => {
  const wantsHtml = (req.method === 'GET' || req.method === 'HEAD')
    && !req.path.startsWith('/api')
    && !(req.headers.accept || '').includes('application/json');
  if (wantsHtml) {
    res.status(404).type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>No encontrado</title>
<body style="font-family:system-ui;background:#0f172a;color:#e2e8f0;padding:2rem">
  <h1>404</h1>
  <p>No se encontró <code>${String(req.path).replace(/[<>&]/g, '')}</code></p>
  <p><a href="/index.html" style="color:#60a5fa">Volver al inicio</a></p>
</body></html>`);
    return;
  }
  res.status(404).json({ error: 'Not found' });
});

ensureAdmin();
purgeExpiredSessions();
setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref();

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      // Solo IPs útiles en LAN (evita adaptadores WSL/Hyper-V si hay Wi-Fi/Ethernet)
      out.push({ address: entry.address, iface: entry.interfaceName || '' });
    }
  }
  // Prioriza Wi-Fi / Ethernet / en0 / wlan
  out.sort((a, b) => {
    const score = (n) => (/wi-?fi|ethernet|wlan|en0|local area/i.test(n.iface) ? 0 : 1);
    return score(a) - score(b);
  });
  return out;
}

app.listen(PORT, HOST, () => {
  const lan = lanAddresses();
  console.log(`PocketTools listening on http://${HOST}:${PORT} (${isProd ? 'production' : 'development'})`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const { address, iface } of lan) {
    console.log(`  Red:     http://${address}:${PORT}  (${iface})`);
  }
  if (lan.length === 0) {
    console.log('  Red:     (no se detectaron IPs de LAN — revisa el Wi-Fi)');
  }
});

process.on('SIGINT', () => {
  closeDatabase();
  process.exit(0);
});
