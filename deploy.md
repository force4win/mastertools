# Deploy en Railway — PocketTools

> **¿Prefieres solo el panel web (sin CLI)?** Usa la guía **[deploy-ui.md](./deploy-ui.md)** —
> paso a paso con la interfaz visual de Railway, valores listos para copiar y pegar.

Guía paso a paso para publicar PocketTools en [Railway](https://railway.app) con **SQLite persistente** (Volume).

---

## 1. Requisitos previos

- Cuenta en [Railway](https://railway.app) (plan Hobby alcanza).
- Proyecto subido a **GitHub** (o GitLab/Bitbucket).
- El repo debe incluir al menos:
  - `package.json`, `Dockerfile`, `railway.toml`
  - `server/`, `docs/`
  - `README.md` / este `deploy.md`

### Comprobar que el proyecto está listo (local)

```bash
npm install
npm run check
```

`npm run check` debe terminar con **“Todo compila”**.

---

## 2. Subir el código a GitHub

Si aún no tienes repo:

```bash
git init
git add .
git commit -m "PocketTools: app con auth y SQLite lista para Railway"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/pockettools.git
git push -u origin main
```

> `.gitignore` ya excluye `node_modules/`, `data/` y `.env`. **No subas** el `.env` ni la base `data/*.db`.

---

## 3. Crear el proyecto en Railway

1. Entra en [railway.app](https://railway.app) → **New Project**.
2. Elige **Deploy from GitHub repo**.
3. Autoriza Railway y selecciona el repo `pockettools`.
4. Railway detecta el `Dockerfile` y empieza el build.

Si prefieres CLI:

```bash
npm i -g @railway/cli
railway login
railway init
railway up
```

---

## 4. Volume para SQLite (obligatorio)

El disco de Railway es **efímero**: sin Volume, la base se borra en cada deploy o reinicio.

1. En la vista del servicio → pestaña **Volumes** (o **+ New** → **Volume**).
2. **Mount path**: `/data`
3. El nombre del volume da igual (ej. `pockettools-data`).

Queda asociado al servicio; no hace falta más config de disco.

---

## 5. Variables de entorno

En el servicio → **Variables**:

| Variable | Valor | Nota |
|----------|-------|------|
| `NODE_ENV` | `production` | Activa cookies Secure, HSTS, etc. |
| `DATABASE_PATH` | `/data/pockettools.db` | **Dentro** del mount del Volume |
| `TRUST_PROXY` | `1` | Railway actúa como proxy |
| `BACKUP_TOKEN` | *(ver abajo)* | Token para backups con `curl` (POST) |

> `SESSION_SECRET` no se usa en el código actual. `PORT` lo inyecta Railway automáticamente; no hace falta fijarlo.

### Generar `BACKUP_TOKEN`

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Pega el resultado como variable en Railway. Se usa así:

```bash
curl -X POST "https://TU-PROYECTO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer TU_BACKUP_TOKEN" \
  -o pockettools-backup.db
```

Ver detalles en **[deploy-ui.md](./deploy-ui.md)** §10.

---

## 6. Build y start

El `Dockerfile` del repo:

- Base `node:20-slim`
- `npm ci --omit=dev`
- Copia `server/` y `docs/`
- `CMD ["node", "server/index.js"]`

`railway.toml` define el healthcheck:

```toml
[build]
builder = "DOCKERFILE"
dockerfilePath = "Dockerfile"

[deploy]
healthcheckPath = "/health"
healthcheckTimeout = 30
restartPolicyType = "ON_FAILURE"
restartPolicyMaxRetries = 3
```

Railway debería usar este archivo sin tocar la UI. Si el builder falla por preferencia, en **Settings → Build** elige *Dockerfile* y la ruta `Dockerfile`.

---

## 7. Primer deploy y comprobaciones

1. Espera a que el build termine (puede tardar 2–5 minutos la primera vez).
2. Abre la URL pública: `https://TU-PROYECTO.up.railway.app`
3. **Healthcheck** (importante):

   ```bash
   curl https://TU-PROYECTO.up.railway.app/health
   ```

   Respuesta esperada:

   ```json
   { "ok": true, "db": "up" }
   ```

4. Comprueba el tablero: debe cargar `index.html` con las herramientas.

### Prueba de persistencia (Volume)

1. Crea una cuenta en **Mi cuenta**.
2. Guarda algo (p. ej. un TODO).
3. Railway → **Redeploy** (o *Restart*).
4. Vuelve a entrar: el dato debe seguir ahí.

Si desaparece, revisa que el Volume está montado en `/data` y que `DATABASE_PATH=/data/pockettools.db`.

---

## 8. Dominio propio (opcional)

1. Servicio → **Settings → Networking** → **Custom Domain**.
2. Añade `app.tudominio.com` y crea el CNAME que indique Railway en tu DNS.
3. TLS lo gestiona Railway automáticamente.

---

## 9. Logs y diagnóstico

| Qué | Dónde |
|-----|--------|
| Logs del build y runtime | pestaña **Deployments** → último deployment → **View Logs** |
| Errores de SQLite / permisos | Busca `PocketTools listening` y `DB:` en el arranque |
| Healthcheck fallando | ¿Volume montado? ¿`DATABASE_PATH` correcto? ¿`/health` devuelve 503? |

Arranque esperado en logs:

```
PocketTools listening on :3000 (production)
DB: /data/pockettools.db
```

---

## 10. Copias de seguridad

### A) Panel de administrador (backup completo)

1. Entra como **`root` / `root`** (usuario admin seed).
2. **Mi cuenta** → panel **Administrador**.
3. **Descargar backup de la BD** → guarda el `.db` completo.
4. **Restaurar base de datos** → sube un `.db` previo (la actual se copia como `.db.bak-*`).

Endpoints (solo admin o `BACKUP_TOKEN`):

| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| `GET` / `POST` | `/api/admin/backup` | Cookie admin o `Authorization: Bearer <BACKUP_TOKEN>` | Descarga `pockettools-backup-*.db` |
| `POST` | `/api/admin/restore` | Cookie admin | Body binario `.db` (o JSON `{dataBase64}`) |
| `GET` | `/api/admin/info` | Cookie admin | Ruta y tamaño de la BD |

Backup on-demand con curl:

```bash
curl -X POST "https://TU-PROYECTO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer TU_BACKUP_TOKEN" \
  -o pockettools-backup.db
```

### B) Export por usuario

En la app → **Mi cuenta** → **Descargar mis datos (JSON)**.

### C) Backup manual del archivo SQLite

```bash
sqlite3 /data/pockettools.db ".backup /data/backup-$(date +%Y%m%d-%H%M).db"
```

> Railway **no** hace backup automático del Volume. Haz backups periódicos con el panel admin o manualmente.
>
> **Producción:** entra como `root`/`root` y **cambia la contraseña** desde **Mi cuenta → Cambiar contraseña** (mínimo 8 caracteres). La contraseña vive en la BD SQLite; no hace falta variable de entorno.

---

## 11. Actualizar la app

```bash
git add .
git commit -m "fix: ..."
git push
```

Railway redespliega solo al llegar commits a la rama conectada (`main`).

**No** cambies `DATABASE_PATH` ni quites el Volume entre deploys sin migrar la base.

---

## 12. Checklist de producción

- [ ] Repo en GitHub con `Dockerfile` y `railway.toml`
- [ ] Servicio creado desde el repo
- [ ] Volume montado en **`/data`**
- [ ] Variables: `NODE_ENV`, `DATABASE_PATH`, `TRUST_PROXY`, `BACKUP_TOKEN`
- [ ] `GET /health` → `{"ok":true,"db":"up"}`
- [ ] Registro + login funcionan
- [ ] Dos usuarios no ven los datos del otro
- [ ] Tras **Redeploy**, los datos persisten
- [ ] Backup inicial hecho

---

## 13. Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| `db: "down"` en `/health` | Sin Volume o path mal | Volume `/data` + `DATABASE_PATH=/data/pockettools.db` |
| Datos que desaparecen tras redeploy | Falta Volume | Añadir Volume y re-testear |
| 401 en `/api/data` sin sesión | Comportamiento correcto | Login previo o modo invitado (solo localStorage) |
| Cookies no llegan en HTTPS | `NODE_ENV` ≠ production o `TRUST_PROXY` | `NODE_ENV=production`, `TRUST_PROXY=1` |
| Build falla en `better-sqlite3` | Toolchain nativo | El Dockerfile instala `python3 make g++`; si falla, revisa logs de build |
| Rate limit al registrar muchas cuentas | Límite 20/15 min por IP | Esperar o subir límite en `server/routes/auth.js` |

---

## 14. Variables que NO hay que hardcodear

Nunca subas al repo:

- `SESSION_SECRET`
- Contenido de `.env`
- Archivos `data/*.db`

El `.gitignore` ya los cubre; revísalos antes de `git push`.
