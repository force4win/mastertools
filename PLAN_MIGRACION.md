# Plan de Migración — PocketTools → Railway + SQLite + Usuarios

**Objetivo:** convertir PocketTools (hoy sitio estático con `localStorage`) en una app pública desplegable en Railway, con persistencia en SQLite y un sistema de usuarios que aísla la información por cuenta.

---

## 1. Estado actual (análisis del código)

### Qué es
- App multi-página HTML/CSS/JS puro en `docs/` (patrón GitHub Pages).
- **Sin backend, sin `package.json`, sin build, sin dependencias npm.**
- Índice: `docs/index.html` enlaza a 17 herramientas (+ `juegos.html` con buscaminas/sudoku).
- `docs/app.js` (69 KB) es un **SPA legacy no usado** por `index.html` (el index usa `<a href="*.html">`). Se puede ignorar o eliminar en la migración.

### Stack real
| Capa | Hoy |
|------|-----|
| UI | HTML + CSS + JS inline por página |
| Estado | Objetos JS en memoria |
| Persistencia | `localStorage` (claves `pt_*`) |
| Multi-usuario | No existe |
| Red | Ninguna (`fetch` no se usa) |

### Inventario de datos persistidos

| Herramienta | Clave(s) `localStorage` | Forma del dato | ¿Vale la pena sincronizar? |
|-------------|-------------------------|----------------|----------------------------|
| Tema global | `pt_theme` | string | Sí (prefs) |
| Temas por tool | `pt_tool_themes` | `{toolId: theme}` | Sí (prefs) |
| Último tool | `pt_last_active` | string | Sí (prefs) |
| Notas Rápidas | `pt_notes_content` | string / texto | **Sí** |
| Contador | `pt_counter_val` | número | **Sí** |
| Lista Tareas | `pt_todos` | `[{text, done}]` | **Sí** |
| Tareas & Stats | `pt_tasks`, `pt_tasks_stats` | array + stats diarios | **Sí** |
| Gasolina | `pt_fuel_logs` | `[{id,type,date,dist,gal,cost,...}]` | **Sí** |
| Gastos | `pt_expenses`, `pt_expense_sources`, `pt_expense_cierre` | arrays + timestamp | **Sí** |
| Compras | `pt_shopping_data` | árbol `{id,type,title,children[]}` | **Sí** |
| Hitos | `pt_milestones` | `[{id,type,date,description,image,...}]` | **Sí** |
| Notas Guiadas | `pt_guided_notes` | `[{id,title,lat,lng,items[]}]` | **Sí** |
| Tracker Personas | `pt_tracker_sites` | `[{id,name,persons[]}]` | **Sí** |
| Calendario Ciclo | `pt_ritmo_history`, `pt_ritmo_date` | `[{id,date,registeredAt}]` | **Sí** |
| RutinaQuest | `pt_rutina_data`, prefs | estado gamificado + history | **Sí** |
| Guía TV | `pt_guia_favs` | array de favoritos | **Sí** |
| Timer Secuencias | `pt_timer_sequences` | `[{id,name,intervals[]}]` | **Sí** |
| Generador Pass | — | solo en memoria | No |
| Conversor | — | solo en memoria | No |
| Sudoku / Buscaminas | — | estado de partida | Opcional |

**~23 claves.** La gran mayoría son **documentos JSON por herramienta** (arrays anidados, árboles, mapas `history`). No conviene normalizar todo a tablas tipadas en la primera iteración.

### Riesgos detectados (corregir durante la migración)
1. **XSS:** varias páginas inyectan texto de usuario con `innerHTML` sin escape (`todo.html`, `tasks.html`, `guided.html`, `shopping.html`…). Al exponer la app en público esto se vuelve crítico.
2. **Código duplicado:** el toggle de temas está copiado en ~20 HTML. Extraer a un JS compartido reduce el costo de migrar el storage.
3. **Encoding:** títulos con acentos se ven rotos en algunos archivos (`RÃ¡pidas`) — unificar UTF-8.
4. **`app.js` muerto:** no migrar; documentar y descartar.

---

## 2. Arquitectura objetivo

```
                    ┌─────────────────────────────┐
  Navegador  ─────► │  Servicio único en Railway  │
                    │  (Node.js + Express)        │
                    │                             │
                    │  /api/*   → REST + auth     │
                    │  /*       → estáticos docs/ │
                    └──────────────┬──────────────┘
                                   │
                                   ▼
                          SQLite (better-sqlite3)
                          en Volume de Railway
                          /data/pockettools.db
```

### Por qué un solo servicio
- El front ya es estático multi-página → se sirve desde el mismo Express.
- Un solo deploy, un solo dominio, sin CORS.
- Railway: 1 servicio + 1 Volume. Simple y barato.

### Stack recomendado
| Pieza | Elección | Alternativa |
|-------|----------|-------------|
| Runtime | Node 20+ | — |
| HTTP | **Express 4** | Fastify |
| SQLite | **better-sqlite3** (sync, rápido, cero config) | `node:sqlite` (Node 22+), Drizzle |
| Auth | **sesiones httpOnly cookie** + `bcrypt` | JWT en localStorage (peor: XSS) |
| Validación | `zod` (payloads de API) | a mano |
| Env | `dotenv` local; Railway Variables en prod | — |

**Cookies de sesión** en vez de JWT en `localStorage`: el front ya es vulnerable a XSS; no hay que empeorar el token de auth.

---

## 3. Esquema SQLite

Estrategia: **usuarios + preferencias + documentos JSON por herramienta** (key-value por user). Permite migrar casi sin tocar la lógica de cada tool. Tablas normalizadas se dejan para una fase 2 si hacen falta consultas.

```sql
-- Usuarios
CREATE TABLE users (
  id            TEXT PRIMARY KEY,          -- ulid/uuid
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,             -- bcrypt cost 12
  display_name  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sesiones (cookie httpOnly)
CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,            -- token aleatorio opaco
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT NOT NULL,
  user_agent  TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- Datos por usuario + clave (espejo de localStorage)
CREATE TABLE user_data (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,                -- 'pt_todos', 'pt_fuel_logs', ...
  value      TEXT NOT NULL,                -- JSON
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);

-- Auditoría / sync opcional (fase 2)
CREATE TABLE user_data_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  action TEXT NOT NULL,                    -- 'put' | 'delete'
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

**Índices mínimos:** PK `(user_id, key)` alcanza para el patrón de uso (1 usuario, N claves).

### Claves permitidas (whitelist en backend)
```js
const ALLOWED_KEYS = new Set([
  'pt_theme', 'pt_tool_themes', 'pt_last_active',
  'pt_notes_content', 'pt_counter_val', 'pt_todos',
  'pt_tasks', 'pt_tasks_stats',
  'pt_fuel_logs', 'pt_expenses', 'pt_expense_sources', 'pt_expense_cierre',
  'pt_shopping_data', 'pt_milestones', 'pt_guided_notes', 'pt_tracker_sites',
  'pt_ritmo_history', 'pt_ritmo_date',
  'pt_rutina_data', 'pt_rutina_chart_pref', 'pt_rutina_theme_pref',
  'pt_guia_favs', 'pt_timer_sequences'
]);
```
Rechazar cualquier otra clave. Evita que un cliente escriba basura o intente inyectar SQL/JSON malicioso a otros usuarios (aunque el scope ya está por `user_id`).

---

## 4. Sistema de usuarios

### Flujos
1. **Registro:** email + password (mín. 8 chars) + nombre opcional.
2. **Login:** crea `sessions`, setea cookie `pt_session` (httpOnly, Secure, SameSite=Lax, 30 días).
3. **Logout:** borra la sesión y la cookie.
4. **Quién soy:** `GET /api/me` → `{ user: { id, email, displayName } }` o 401.
5. **Invitado (recomendado):** sin login, los tools siguen con `localStorage`. Al registrarse/iniciar sesión → **“Subir mis datos locales”** migra las claves al servidor. Esto mantiene la app usable de inmediato (pública) sin forzar signup.

### Modelo de acceso
| Ruta | Auth |
|------|------|
| `/*` (HTML/CSS/JS estáticos) | pública |
| `GET /api/me` | opcional |
| `POST /api/auth/register` \| `login` \| `logout` | pública / sesión |
| `GET/PUT/DELETE /api/data/:key` | **requiere sesión** |
| `GET/PUT /api/data` (bulk) | **requiere sesión** |
| `POST /api/data/import` | **requiere sesión** |

### Seguridad obligatoria
- Passwords con `bcrypt` (cost 12).
- Rate-limit en `/api/auth/*` (p. ej. `express-rate-limit`: 10 intentos / 15 min / IP).
- Validación con `zod` en todos los bodies.
- Escape de HTML en el front (`textContent` o helper `esc()`) — **fase 1, no opcional**.
- Headers: `helmet`, `X-Content-Type-Options`, CSP básica.
- No logear passwords ni cookies.
- Límite de tamaño de payload (`express.json({ limit: '1mb')`) — los JSON de tools son pequeños.

---

## 5. API REST

Base: `/api`

| Método | Ruta | Body / Query | Respuesta |
|--------|------|--------------|-----------|
| POST | `/auth/register` | `{email, password, displayName?}` | `{user}` + Set-Cookie |
| POST | `/auth/login` | `{email, password}` | `{user}` + Set-Cookie |
| POST | `/auth/logout` | — | `{ok:true}` |
| GET | `/me` | — | `{user}` \| 401 |
| GET | `/data` | — | `{ "pt_todos": [...], ... }` (todas las claves del user) |
| GET | `/data/:key` | key whitelist | `{key, value, updatedAt}` |
| PUT | `/data/:key` | `{value: <json>}` | `{ok:true}` |
| DELETE | `/data/:key` | — | `{ok:true}` |
| PUT | `/data` | `{ "pt_todos": [...], "pt_theme": "dark" }` | bulk upsert |
| GET | `/health` | — | `{ok:true, db:'up'}` (para Railway healthcheck) |

**Semántica PUT:** sobrescribe el JSON completo de esa clave (igual que `localStorage.setItem`). No hay merge — el front ya manda el documento completo en cada `save()`.

---

## 6. Migración del frontend (mínima fricción)

### 6.1 Adapter de storage (pieza clave)

Crear `docs/storage.js` con **la misma interfaz** que usa el código actual, para poder reemplazar llamadas sin reescribir la lógica de cada tool:

```js
// API pública — misma forma que localStorage
window.PTStore = {
  async getItem(key)      // string | null  (JSON stringificado internamente)
  async setItem(key, val)
  async removeItem(key)
  async syncFromLocal()   // sube localStorage → servidor (solo logueado)
  async loadAll()         // precarga /api/data al login
  mode: 'local' | 'cloud'
};
```

**Modo híbrido:**
- Sin sesión → `mode='local'`, usa `localStorage` (app pública usable ya).
- Con sesión → `mode='cloud'`, lee/escribe vía `fetch('/api/data/...')` con cookies.
- Al login: opcional “¿Subir datos de este navegador?” → `PUT /api/data` bulk.
- Cache local: guardar también en `localStorage` como cache offline + fallback si la red falla (escritura dual).

### 6.2 Cambios por página (patrón repetible)

Hoy (en cada HTML):
```js
let todos = JSON.parse(localStorage.getItem('pt_todos') || '[]');
function save() { localStorage.setItem('pt_todos', JSON.stringify(todos)); }
```

Propuesto:
```js
let todos = [];
async function boot() {
  todos = JSON.parse(await PTStore.getItem('pt_todos') || '[]');
  render();
}
async function save() {
  await PTStore.setItem('pt_todos', JSON.stringify(todos));
}
```

**Optimización:** como casi todas las páginas hacen `getItem` una vez al cargar y `setItem` en cada mutación, basta:
1. Cargar todas las claves al arrancar la página (`GET /api/data` una vez).
2. `setItem` async fire-and-forget con debounce (150–300 ms) para no golpear la API en cada tecla.

### 6.3 Orden de intervención por página

| Prioridad | Páginas | Motivo |
|-----------|---------|--------|
| P0 | `storage.js`, auth UI, `index.html` | base |
| P1 | `todo`, `tasks`, `notes`, `gastos`, `shopping` | datos de uso diario |
| P2 | `fuel`, `tracker`, `guided`, `tiers`, `timer`, `ritmo`, `rutina` | datos personales valiosos |
| P3 | `guia-tv`, `counter`, `juegos`, `sudoku`, `buscaminas`, `password`, `converter` | prefs o sin persistencia crítica |

### 6.4 UI de autenticación
- Botón “Entrar / Registrarse” en `index.html` y un include ligero en cada tool (o solo en index + panel de cuenta).
- Página `account.html`: login, registro, logout, “subir datos locales”, “descargar mis datos” (export JSON), “borrar cuenta”.
- Indicador de modo: `Local` (nube tachada) vs `Sincronizado` (nube).

### 6.5 Limpieza (recomendada, barata)
- Extraer el bloque duplicado de temas a `docs/theme.js`.
- Unificar charset UTF-8 real en todos los HTML.
- Eliminar `app.js` (legacy sin uso) o moverlo a `docs/_legacy/`.
- Helper `esc(str)` y usarlo en todos los `innerHTML` con datos de usuario.

---

## 7. Estructura de carpetas propuesta

```
pockettoolsRailway/
├── PLAN_MIGRACION.md          # este documento
├── package.json
├── Dockerfile                 # o usar Nixpacks de Railway
├── railway.toml               # (opcional) healthcheck, volume
├── .env.example               # PORT, DATABASE_PATH, SESSION_SECRET
├── server/
│   ├── index.js               # Express: static + api + listen
│   ├── db.js                  # better-sqlite3 + schema + migrate
│   ├── auth.js                # register/login/session middleware
│   ├── routes/
│   │   ├── auth.js
│   │   └── data.js
│   └── middleware/
│       ├── requireAuth.js
│       └── rateLimit.js
├── docs/                      # front estático (se sirve tal cual)
│   ├── index.html
│   ├── account.html           # NUEVO
│   ├── storage.js             # NUEVO adapter
│   ├── theme.js               # NUEVO (extraído)
│   └── *.html                 # tools existentes
└── data/                      # LOCAL ONLY — .gitignore
    └── pockettools.db
```

`docs/` se mantiene como carpeta estática para no renombrar nada (y por familiaridad con GitHub Pages).

---

## 8. Despliegue en Railway

### 8.1 Servicio
- **Build:** Nixpacks detecta `package.json` → `npm install` → `npm start`.
- **Start:** `node server/index.js`
- **Port:** `process.env.PORT` (Railway lo inyecta).
- **Healthcheck:** `GET /health` → 200.

### 8.2 SQLite + Volume (crítico)
El filesystem de Railway es **efímero**: sin Volume, la DB se borra en cada deploy/reinicio.

1. En el proyecto Railway → servicio → **Add Volume**.
2. Mount path: `/data`.
3. Variable: `DATABASE_PATH=/data/pockettools.db`.
4. Local: `DATABASE_PATH=./data/pockettools.db`.
5. Al arrancar: `mkdir -p` del directorio + `PRAGMA journal_mode=WAL` + `PRAGMA foreign_keys=ON`.

### 8.3 Variables de entorno
| Variable | Local | Railway |
|----------|-------|---------|
| `PORT` | `3000` | inyectado |
| `DATABASE_PATH` | `./data/pockettools.db` | `/data/pockettools.db` |
| `SESSION_SECRET` | random en `.env` | **Variable secreta** (≥ 32 bytes) |
| `NODE_ENV` | `development` | `production` |
| `TRUST_PROXY` | `0` | `1` (para rate-limit y cookies seguras detrás del proxy) |

### 8.4 `Dockerfile` (si no se usa Nixpacks)
```dockerfile
FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY docs ./docs
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server/index.js"]
```
`better-sqlite3` compila nativo: en `node:20-slim` puede hacer falta `python3 make g++` en build, o usar la prebuild oficial (viene en releases). Verificar en el primer build de Railway.

### 8.5 Pasos de deploy
1. Repo Git + push a GitHub.
2. Railway → New Project → Deploy from GitHub.
3. Add Volume `/data`.
4. Set `SESSION_SECRET`, `DATABASE_PATH`.
5. Primer deploy → comprobar `/health`.
6. Registro de prueba → crear dato → redeploy → verificar que **el dato persiste** (prueba de Volume).
7. Dominio: `*.up.railway.app` gratis o dominio custom.

### 8.6 Copias de seguridad
- Endpoint admin o cron local: `sqlite3 /data/pockettools.db ".backup /data/backup-$(date).db"`.
- Export por usuario desde `account.html` (JSON download) — ya contemplado.
- Railway no hace backup automático del Volume → documentar backup manual periódico o un job simple.

---

## 9. Fases de implementación

### Fase 0 — Preparación (½ día)
- [ ] `git init` + `.gitignore` (`node_modules`, `data/`, `.env`)
- [ ] `package.json` + Express + better-sqlite3 + bcrypt + zod + helmet + cookie-parser + express-rate-limit
- [ ] `server/db.js` con schema + WAL
- [ ] `GET /health` + static de `docs/`
- [ ] Deploy vacío a Railway + Volume + comprobación `/health`

### Fase 1 — Auth (1 día)
- [ ] Tabla `users` + `sessions`
- [ ] `POST /auth/register|login|logout`, `GET /me`
- [ ] Cookie httpOnly + middleware `requireAuth`
- [ ] `account.html` (UI login/registro/logout)
- [ ] Rate-limit + validación zod

### Fase 2 — API de datos + adapter (1 día)
- [ ] CRUD `/api/data` y `/api/data/:key` con whitelist
- [ ] `docs/storage.js` (híbrido local/cloud + debounce)
- [ ] Script de import bulk desde localStorage al login
- [ ] Export JSON desde la cuenta

### Fase 3 — Migrar tools (2–3 días)
- [ ] P0: `index.html` + auth indicator
- [ ] P1: `todo`, `tasks`, `notes`, `gastos`, `shopping`
- [ ] P2: `fuel`, `tracker`, `guided`, `tiers`, `timer`, `ritmo`, `rutina`
- [ ] P3: resto
- [ ] Escape XSS en todos los `innerHTML` de datos de usuario

### Fase 4 — Hardening y release (½–1 día)
- [ ] helmet + CSP + cookies `Secure` en prod
- [ ] UTF-8 unificado
- [ ] Eliminar/mover `app.js`
- [ ] Prueba end-to-end: 2 usuarios, datos aislados, persistencia tras redeploy
- [ ] README de deploy (variables, volume, backup)

**Estimación total: ~5–6 días** de trabajo enfocado (menos si se paraleliza la migración de tools).

---

## 10. Decisiones clave (confirmadas por defecto)

| # | Decisión | Default | Alternativa |
|---|----------|---------|-------------|
| 1 | Un solo servicio (API + estáticos) | **Sí** | Front separado (más complejo, CORS) |
| 2 | Esquema JSON key-value por user | **Sí (fase 1)** | Normalizar tablas por tool (fase 2) |
| 3 | Auth por cookie de sesión | **Sí** | JWT |
| 4 | Modo invitado con localStorage | **Sí** | Login obligatorio |
| 5 | Migración “subir datos locales” al login | **Sí** | Empezar vacío en la nube |
| 6 | Stack Node + Express + better-sqlite3 | **Sí** | Python/FastAPI, Next.js |
| 7 | Mantener multi-página HTML | **Sí** | Reescribir a SPA/React (mucho más caro) |

---

## 11. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|--------|---------|------------|
| Volume mal configurado → datos se pierden | Alto | Checklist de deploy + prueba de persistencia post-redeploy |
| `better-sqlite3` falla al compilar en Railway | Medio | Dockerfile con toolchain o `node:sqlite` (Node 22) |
| XSS + cookie de sesión = cuenta tomada | Alto | Escape de HTML, CSP, SameSite, sin tokens en localStorage |
| Escrituras concurrentes (2 pestañas) | Bajo | Última escritura gana (igual que localStorage); debounce |
| JSON demasiado grande (`pt_rutina_data`) | Bajo | `limit: '1mb'` + monitoreo de tamaño |
| Contenido ofensivo/ilegal al ser pública | Medio | Aviso legal, posibilidad de rate-limit por user, “borrar cuenta” |

---

## 12. Fuera de alcance (por ahora)

- OAuth (Google/GitHub) — se puede añadir después encima de `users`.
- Sincronización en tiempo real (websockets).
- Multi-dispositivo con conflictos (CRDT) — última escritura gana.
- App móvil nativa / PWA offline completa.
- Normalización SQL de cada herramienta.
- Sistema de sharing entre usuarios.

---

## 13. Criterios de aceptación

1. La app se despliega en Railway y responde en la URL pública.
2. Un usuario puede registrarse, iniciar sesión y cerrar sesión.
3. Dos usuarios no ven los datos del otro (verificado con 2 cuentas).
4. Los datos persisten tras redeploy/reinicio del servicio (Volume OK).
5. Sin login, las herramientas siguen funcionando con `localStorage`.
6. Al iniciar sesión se pueden subir los datos locales existentes.
7. El texto del usuario no ejecuta HTML/JS en el navegador (XSS mitigado).
8. `GET /health` devuelve 200 de forma estable.

---

## 14. Siguiente paso

Aprobado el plan → **Fase 0** (proyecto Node + Express + SQLite + deploy base en Railway), luego Fase 1 (auth) sin tocar aún las tools, para tener el backend sólido antes de migrar las 20 páginas.
