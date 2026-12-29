# PocketTools

Utilidades personales en el navegador — notas, tareas, gastos, gasolina, rutinas, calendario, timer, juegos y más — con **cuenta de usuario**, persistencia en **SQLite** y sync en la nube.

Sin cuenta todo funciona en tu navegador (`localStorage`). Si te registras, los datos se guardan por usuario en el servidor y puedes llevarlos de un dispositivo a otro.

---

## Características

- **17+ herramientas** en una sola app (tablero en `index.html`)
- **Modo invitado** sin registro (datos locales)
- **Cuentas** con email y contraseña (sesión en cookie httpOnly)
- **Sync por usuario** de las claves `pt_*` hacia SQLite
- **Importar** datos locales a la nube / **exportar** JSON desde la cuenta
- **Temas** (dark, light, matrix, kids, cyberpunk, nordic, forest)
- Escape HTML en textos de usuario (mitigación XSS)

---

## Stack

| Capa | Tecnología |
|------|------------|
| Frontend | HTML + CSS + JS (multi-página en `docs/`) |
| API / servidor | Node.js 20+, Express |
| Base de datos | SQLite (`better-sqlite3`) |
| Auth | Cookie de sesión + bcryptjs |
| Deploy | Railway (Dockerfile + Volume) |

---

## Estructura del repositorio

```
pockettools/
├── README.md              # este documento
├── deploy.md              # guía detallada Railway
├── PLAN_MIGRACION.md      # plan de migración original
├── package.json
├── Dockerfile
├── railway.toml
├── .env.example
├── server/
│   ├── index.js           # Express (estáticos + API)
│   ├── db.js              # SQLite + schema
│   ├── auth.js            # usuarios y sesiones
│   ├── routes/
│   │   ├── auth.js        # /api/auth/*
│   │   └── data.js        # /api/data/*
│   └── middleware/
│       └── requireAuth.js
├── docs/                  # frontend (se sirve tal cual)
│   ├── index.html         # tablero de herramientas
│   ├── account.html       # login / registro / export
│   ├── storage.js         # PTStore (localStorage ⇄ nube)
│   └── *.html             # herramientas
├── scripts/
│   └── check-syntax.cjs   # node --check (sin arrancar el server)
└── data/                  # SQLite local (gitignored)
```

---

## Desarrollo local

### Requisitos

- Node.js 20 o superior
- npm

### Puesta en marcha

```bash
cp .env.example .env
# Edita SESSION_SECRET con un valor aleatorio largo

npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

### Comandos

| Comando | Descripción |
|---------|-------------|
| `npm start` | Arranca el servidor |
| `npm run dev` | Arranca con watch y carga `.env` |
| `npm run check` | Comprueba sintaxis JS (no ejecuta el servidor) |

### Variables de entorno

| Variable | Ejemplo local | Descripción |
|----------|---------------|-------------|
| `PORT` | `3000` | Puerto HTTP |
| `DATABASE_PATH` | `./data/pockettools.db` | Ruta del archivo SQLite |
| `SESSION_SECRET` | *(aleatorio ≥ 32 bytes)* | Secreto de sesión |
| `NODE_ENV` | `development` | `production` en Railway |
| `TRUST_PROXY` | `0` | `1` detrás de proxy (Railway) |

---

## API (resumen)

Base: `/api`

| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| `POST` | `/auth/register` | — | `{ email, password, displayName? }` |
| `POST` | `/auth/login` | — | `{ email, password }` |
| `POST` | `/auth/logout` | — | Borra cookie de sesión |
| `GET` | `/auth/me` | sí | Usuario actual |
| `GET` | `/data` | sí | Todas las claves del usuario |
| `GET` | `/data/:key` | sí | Una clave (whitelist `pt_*`) |
| `PUT` | `/data/:key` | sí | `{ value }` sobrescribe |
| `PUT` | `/data` | sí | Bulk upsert |
| `DELETE` | `/data/:key` | sí | Borra una clave |
| `GET` | `/health` | — | `{ ok, db }` (healthcheck) |
| `GET` | `/api/admin/backup` | admin | Descarga SQLite completo |
| `POST` | `/api/admin/restore` | admin | Restaura desde `.db` |
| `GET` | `/api/admin/info` | admin | Ruta/tamaño de la BD |

La whitelist de claves está en `server/routes/data.js`.

---

## Cómo funciona el sync

1. `docs/storage.js` define `PTStore`.
2. Al cargar cada herramienta se espera `PTStore.ready` (hidratación desde la nube si hay sesión).
3. Las páginas siguen usando `localStorage`; el adapter propaga los cambios `pt_*` al servidor (debounce).
4. `account.html` permite subir datos del navegador y exportar el JSON completo.

---

## Seguridad

- Contraseñas: bcryptjs, cost 12
- Cookie `pt_session`: httpOnly, Secure en prod, SameSite=Lax, 30 días
- Hash SHA-256 del token de sesión en base de datos
- Rate limit en `/api/auth/*`
- Helmet + CSP, HSTS (prod), `X-Frame-Options`, `nosniff`
- Escape de HTML (`ptEsc`) en plantillas con texto de usuario
- Solo claves `pt_*` permitidas en `/api/data`

### Usuario administrador

| Campo | Valor |
|-------|--------|
| Usuario | `root` |
| Contraseña | `root` (inicial, embebida en la BD al primer arranque) |

Se crea solo al arrancar el servidor (`ensureAdmin`) y queda guardada en SQLite. En **Mi cuenta** aparece:

- **Cambiar contraseña** (cualquier usuario, incluido `root`) — `POST /api/auth/change-password`
- **Administrador** (solo `is_admin`):
  - **Descargar backup de la BD** (`GET /api/admin/backup`)
  - **Restaurar base de datos** (`POST /api/admin/restore`)

> En producción, entra como `root`/`root` y **cambia la contraseña** de inmediato (mínimo 8 caracteres).

---

## Producción

Las instrucciones paso a paso para **Railway** (Volume, variables, healthcheck, backup) están en **[deploy.md](./deploy.md)**.

---

## Licencia / autoría

© 2026 PocketTools — ALV INC. Todos los derechos reservados.
