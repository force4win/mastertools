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
├── deploy-ui.md           # guía Railway solo con interfaz visual (sin CLI)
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
# Edita BACKUP_TOKEN con un valor aleatorio largo
# (opcional para desarrollo local; necesario si vas a probar el backup con curl)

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
| `BACKUP_TOKEN` | *(aleatorio ≥ 32 bytes)* | Token para descargar backups con `curl` |
| `SESSION_SECRET` | *(opcional)* | No se usa en el código actual |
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
| `GET` / `POST` | `/admin/backup` | admin o `BACKUP_TOKEN` | Descarga SQLite completo (`.db`) |
| `POST` | `/admin/restore` | admin | Restaura desde `.db` |
| `GET` | `/admin/info` | admin | Ruta/tamaño de la BD |
| `GET` | `/admin/users` | admin | Lista de usuarios |
| `POST` | `/admin/users/:id/password` | admin | Reset de contraseña de un usuario |

La whitelist de claves está en `server/routes/data.js`.

---

## Backup con `curl` (on-demand)

El endpoint `POST /api/admin/backup` genera un `.db` consistente de **toda** la base
(SQLite + WAL) y lo devuelve como descarga. Está pensado para scripts, cron o
descargar la BD sin abrir el navegador.

### 1. Configura el token

Genera un token aleatorio:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Guárdalo en la variable de entorno `BACKUP_TOKEN` (en `.env` local o en Railway → Variables).

### 2. Descarga el backup

Sustituye `https://TU-SERVICIO.up.railway.app` por tu URL y `TU_TOKEN` por tu `BACKUP_TOKEN`:

```bash
curl -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer TU_TOKEN" \
  -o "pockettools-backup.db"
```

PowerShell (una sola línea):

```powershell
curl.exe -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" -H "Authorization: Bearer TU_TOKEN" -o "pockettools-backup.db"
```

Con fecha en el nombre (bash):

```bash
curl -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer TU_TOKEN" \
  -o "pockettools-backup-$(date +%Y%m%d-%H%M).db"
```

También se acepta la cabecera `X-Backup-Token: TU_TOKEN`, y `GET` con el mismo token.

### 3. Respuesta

| Cabecera | Valor |
|----------|-------|
| `Content-Type` | `application/octet-stream` |
| `Content-Disposition` | `attachment; filename="pockettools-backup-AAAA-MM-DD-HH-mm-ss.db"` |

El archivo resultante es una base **SQLite** válida (`SQLite format 3`). Puedes
restaurarlo desde **Mi cuenta → Administrador → Restaurar base de datos**.

### Errores

| Código | Causa | Solución |
|--------|-------|----------|
| `401` | Falta `BACKUP_TOKEN` o no coincide | Crear/ajustar la variable y el header |
| `403` | Cookie de sesión sin permisos de admin | Enviar solo el Bearer token, sin cookies |
| `500` | Error al generar el backup | Revisar logs del servidor |

> **Seguridad:** trata `BACKUP_TOKEN` como un secreto (no lo subas al repo).
> Cualquiera que lo tenga puede descargar **toda** la base de datos.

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
  - **Descargar backup de la BD** (`GET`/`POST /api/admin/backup`)
  - **Restaurar base de datos** (`POST /api/admin/restore`)

> En producción, entra como `root`/`root` y **cambia la contraseña** de inmediato (mínimo 8 caracteres).
>
> Para backups automáticos o por script, usa el endpoint con `BACKUP_TOKEN` — ver
> **[Backup con curl](#backup-con-curl-on-demand)**.

---

## Producción

Las instrucciones paso a paso para **Railway** (Volume, variables, healthcheck, backup) están en **[deploy.md](./deploy.md)**.
Si quieres hacerlo **solo con la interfaz visual** (sin CLI de Railway), sigue **[deploy-ui.md](./deploy-ui.md)**.

---

## Licencia / autoría

© 2026 PocketTools — ALV INC. Todos los derechos reservados.
