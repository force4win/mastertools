# Deploy PocketTools en Railway — Solo interfaz visual

Guía completa para publicar PocketTools usando **únicamente el panel web de Railway**.
No necesitas instalar el CLI de Railway ni tocar la terminal de Railway.

Tiempo estimado: **10–15 minutos**.

---

## 0. Lo único que necesitas

| Requisito | Detalle |
|-----------|---------|
| Cuenta de GitHub | El código ya está en `github.com/force4win/mastertools` (rama `main`) |
| Cuenta en Railway | [railway.com](https://railway.com) — plan **Hobby** es suficiente |
| Navegador web | Chrome / Edge / Firefox |

**No necesitas:** Railway CLI, Docker local, base de datos externa, dominio propio.

---

## 1. Valores exactos que vas a copiar (resumen)

Tenlos a mano. Cada uno se usa en un paso concreto más abajo.

```
Nombre del volume:     pockettools-data
Mount path del volume: /data
```

```
NODE_ENV=production
DATABASE_PATH=/data/pockettools.db
TRUST_PROXY=1
BACKUP_TOKEN=PEGAR_AQUI_TOKEN_GENERADO
```

```
https://TU-SERVICIO.up.railway.app/health
```

Respuesta esperada de `/health`:

```json
{"ok":true,"db":"up"}
```

Credenciales iniciales de admin (cámbialas después):

```
Usuario:     root
Contraseña:  root
```

> **Nota sobre `SESSION_SECRET`:** el código actual no usa esa variable (las sesiones
> se guardan en SQLite con tokens aleatorios). **No hace falta crearla.**
>
> **`BACKUP_TOKEN`** sí se usa: es el “pase” que te permite descargar backups con `curl`
> (paso 4 y 10). Si no la creas, el backup con `curl` no funcionará.

---

## 2. Crear el proyecto en Railway

1. Abre [railway.com](https://railway.com) e inicia sesión (Google / GitHub / email).
2. Pulsa **New Project** (botón superior derecho, o el botón **+ New** del dashboard).
3. Elige **Deploy from GitHub repo**.
4. Si es la primera vez:
   - Pulsa **Connect GitHub account** / **Authorize**.
   - Autoriza a Railway a leer tus repos (puedes limitarlo al repo `mastertools`).
5. En la lista de repos, selecciona **`force4win/mastertools`**.
6. Railway detecta el `Dockerfile` del repo y arranca el build automáticamente.

Verás un **servicio** en el canvas (un recuadro con el nombre del repo) y un
deployment en curso (barra de progreso / spinner).

> No cierres la pestaña del build todavía: en los siguientes pasos configuras
> el Volume y las variables **mientras** o **después** del primer build.
> Si el primer build falla por falta de Volume/variables, lo reintentaremos en el paso 6.

---

## 3. Volume para SQLite (OBLIGATORIO)

Sin Volume, la base de datos se borra en cada deploy o reinicio. Es el paso más importante.

### 3.1 Crear el Volume

En el canvas del proyecto (la vista con el recuadro del servicio):

1. Pulsa **+ New** (parte superior del canvas).
2. Elige **Volume**.
3. Rellena:
   - **Name** → copia y pega:

     ```
     pockettools-data
     ```

   - **Mount Path** (o *Mount path*) → copia y pega:

     ```
     /data
     ```

   - **Service** / **Attach to** → selecciona tu servicio (`mastertools` o el nombre que aparezca).

4. Confirma con **Deploy** / **Add** / **Create** (el texto del botón varía según la versión de la UI).

### 3.2 Si no ves “+ New → Volume”

Alternativa (misma UI, otra ruta):

1. Haz clic sobre el **servicio** (el recuadro del repo).
2. En el panel lateral o en las pestañas del servicio, busca **Settings**.
3. Busca la sección **Volume** / **Volumes**.
4. Pulsa **Mount Volume** / **+ Volume**.
5. Usa el mismo mount path:

   ```
   /data
   ```

### 3.3 Cómo saber que está bien

En **Settings → Volume** del servicio debe verse algo como:

| Campo | Valor |
|-------|-------|
| Name | `pockettools-data` (o el nombre elegido) |
| Mount Path | `/data` |
| Status | attached / active |

---

## 4. Variables de entorno

El `Dockerfile` ya trae valores por defecto, pero se recomienda fijarlos en la UI
para verlos y cambiarlos sin reconstruir la imagen.

1. Clic en el **servicio**.
2. Pestaña **Variables**.
3. Tienes dos formas. Usa **una sola**.

### Opción A — Editor rápido (recomendada)

1. Primero genera tu token de backup. Abre una terminal **local** (PowerShell o CMD) en la carpeta del proyecto y ejecuta:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

2. Copia la cadena que imprime (algo tipo `K7f9..._xY`). Es tu `BACKUP_TOKEN`.
3. En Railway, pulsa **Raw Editor** / **Edit raw variables** (o el botón de editor tipo texto).
4. Copia y pega **este bloque entero** y **sustituye** `PEGAR_AQUI_TOKEN_GENERADO` por tu token:

```
NODE_ENV=production
DATABASE_PATH=/data/pockettools.db
TRUST_PROXY=1
BACKUP_TOKEN=PEGAR_AQUI_TOKEN_GENERADO
```

5. Guarda (**Save** / **Update Variables**). Railway puede redesplegar solo: es normal.

### Opción B — Variable a variable

Pulsa **+ New Variable** (o **Add Variable**) y crea exactamente estas cuatro:

| Name (copiar) | Value (copiar) |
|---------------|----------------|
| `NODE_ENV` | `production` |
| `DATABASE_PATH` | `/data/pockettools.db` |
| `TRUST_PROXY` | `1` |
| `BACKUP_TOKEN` | *(el token generado con node arriba)* |

Valores exactos (por si copias uno a uno):

```
NODE_ENV
production
```

```
DATABASE_PATH
/data/pockettools.db
```

```
TRUST_PROXY
1
```

```
BACKUP_TOKEN
PEGAR_AQUI_TOKEN_GENERADO
```

> **`PORT` no la crees.** Railway la inyecta sola.
> **`HOST` no hace falta.** El servidor escucha en `0.0.0.0` por defecto.
> **`SESSION_SECRET` no hace falta.** El código actual no la lee.

---

## 5. Dominio público (para abrir la app)

1. Clic en el **servicio**.
2. Pestaña **Settings**.
3. Sección **Networking** / **Public Networking**.
4. Pulsa **Generate Domain** / **+ Custom Domain** → **Generate Domain**.
5. Railway te da una URL tipo:

```
https://mastertools-production-XXXX.up.railway.app
```

Cópiala y guárdala. La usarás en los pasos siguientes.

> TLS/HTTPS lo gestiona Railway. No hace falta certificados.

---

## 6. Primer deploy y comprobación

### 6.1 Esperar al build

1. Ve a la pestaña **Deployments** del servicio.
2. El último deployment debe pasar de *Building* → *Success* / *Deployed*.
3. La primera vez puede tardar **2–5 minutos** (compila `better-sqlite3`).

Si ves error, ve al **paso 9 (Problemas frecuentes)**.

### 6.2 Abrir la app

1. Abre en el navegador la URL del paso 5:

```
https://TU-SERVICIO.up.railway.app
```

2. Debe cargar el tablero de PocketTools (índice de herramientas).

### 6.3 Comprobar el healthcheck

En el navegador, añade `/health` al final de la URL:

```
https://TU-SERVICIO.up.railway.app/health
```

Debe verse **exactamente**:

```json
{"ok":true,"db":"up"}
```

| Ves | Significa |
|-----|-----------|
| `{"ok":true,"db":"up"}` | Perfecto: app + base de datos OK |
| `{"ok":false,"db":"down"}` | Volume mal montado o `DATABASE_PATH` incorrecto |
| Timeout / 404 / error del navegador | Servicio aún desplegando o dominio mal generado |

### 6.4 Revisar logs (opcional)

1. Pestaña **Deployments** → clic en el último deployment.
2. **View Logs**.
3. Al arrancar debería verse algo como:

```
PocketTools listening on http://0.0.0.0:XXXX (production)
```

Y no debe haber errores de SQLite.

---

## 7. Prueba de persistencia (obligatoria)

Comprueba que el Volume funciona de verdad:

1. Abre la app → **Mi cuenta** (o `/account.html`).
2. Regístrate con un usuario de prueba (email + contraseña).
3. Guarda algo: por ejemplo crea un **TODO** o una **nota**.
4. En Railway: servicio → pestaña **Deployments** → botón **⋯** / **Redeploy** (o **Restart**).
5. Espera a que quede en *Success*.
6. Vuelve a entrar en la app con el mismo usuario.

**El dato debe seguir ahí.** Si desaparece:

- Volume con mount path **`/data`** (sin barra final, sin `/app/data`).
- Variable `DATABASE_PATH` = **`/data/pockettools.db`**.

---

## 8. Cambiar la contraseña de admin (producción)

Al primer arranque se crea el usuario admin por defecto:

```
Usuario:     root
Contraseña:  root
```

1. Entra en la app con `root` / `root`.
2. Ve a **Mi cuenta**.
3. **Cambiar contraseña** → elige una contraseña de **mínimo 8 caracteres**.
4. Anótala en tu gestor de contraseñas.

> La contraseña vive en la BD SQLite del Volume. Si restauras un backup antiguo,
> se restaura también la contraseña de ese backup.

---

## 9. Actualizar la app (desde GitHub)

Cada `git push` a `main` redespliega solo. Sin CLI de Railway.

```bash
git add .
git commit -m "fix: ..."
git push
```

En Railway → **Deployments** verás un build nuevo.

**No hagas esto entre deploys:**

- No cambies `DATABASE_PATH`.
- No quites ni cambies el mount path del Volume.
- No borres las variables del paso 4.

---

## 10. Copias de seguridad

Railway **no** hace backup automático del Volume. Hazlo tú.

### A) Backup bajo demanda con `curl` (POST) — recomendado

Sirve para cron, scripts o descargar la BD en un solo comando.

1. Ten a mano:
   - La URL pública de la app (paso 5).
   - Tu `BACKUP_TOKEN` (paso 4).
2. Ejecuta **este comando** (sustituye `TU-SERVICIO` y `PEGAR_AQUI_TOKEN_GENERADO`):

```bash
curl -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer PEGAR_AQUI_TOKEN_GENERADO" \
  -o "pockettools-backup.db"
```

En **PowerShell** (una sola línea):

```powershell
curl.exe -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" -H "Authorization: Bearer PEGAR_AQUI_TOKEN_GENERADO" -o "pockettools-backup.db"
```

3. Debe crearse el archivo `pockettools-backup.db` en la carpeta actual.
4. Comprueba que no está vacío (varios KB como mínimo) y que es SQLite: al abrirlo
   con un visor de BD o al intentar restaurarlo no debe dar error de formato.

**Variantes útiles:**

```bash
# Guardar con fecha en el nombre (bash / Git Bash)
curl -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer PEGAR_AQUI_TOKEN_GENERADO" \
  -o "pockettools-backup-$(date +%Y%m%d-%H%M).db"

# También funciona GET con el mismo token
curl -X GET "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "Authorization: Bearer PEGAR_AQUI_TOKEN_GENERADO" \
  -o "pockettools-backup.db"

# Alternativa con cabecera propia
curl -X POST "https://TU-SERVICIO.up.railway.app/api/admin/backup" \
  -H "X-Backup-Token: PEGAR_AQUI_TOKEN_GENERADO" \
  -o "pockettools-backup.db"
```

**Si devuelve `401`:** el token no coincide o falta la variable `BACKUP_TOKEN` en Railway.
**Si devuelve `403`:** el token es válido pero el usuario de sesión no es admin (usa solo el header Bearer).

Endpoint:

| Método | Ruta | Auth | Respuesta |
|--------|------|------|-----------|
| `POST` | `/api/admin/backup` | `Authorization: Bearer <BACKUP_TOKEN>` o sesión admin | fichero `.db` |
| `GET` | `/api/admin/backup` | igual | fichero `.db` |

### B) Panel de administrador (desde el navegador)

1. Entra como `root` (ya con la contraseña cambiada).
2. **Mi cuenta** → panel **Administrador**.
3. **Descargar backup de la BD** → guarda el archivo `.db`.
4. Para restaurar: **Restaurar base de datos** → sube un `.db` previo.

### C) Export por usuario

**Mi cuenta** → **Descargar mis datos (JSON)**.

### D) Endpoint en el navegador (sesión admin)

Con sesión de admin, abre:

```
https://TU-SERVICIO.up.railway.app/api/admin/backup
```

Descarga `pockettools-backup-*.db`.

---

## 11. Problemas frecuentes

| Síntoma | Causa | Solución (en la UI) |
|---------|-------|---------------------|
| `/health` → `db: "down"` | Volume no montado o path mal | Volume en `/data` + `DATABASE_PATH=/data/pockettools.db` |
| Datos que desaparecen tras redeploy | Falta Volume | Añadir Volume `/data` y repetir el paso 7 |
| Build falla en `better-sqlite3` | Toolchain nativo / build interrumpido | **Redeploy**; si insiste, revisa logs de build (el Dockerfile instala `python3 make g++`) |
| Cookies / login no funcionan en HTTPS | `NODE_ENV` no es `production` | Variables → `NODE_ENV=production` |
| No carga la web / 404 del navegador | Dominio no generado aún | Settings → Networking → **Generate Domain** |
| `401` al llamar `/api/data` | Sin sesión | Login previo; el modo invitado solo usa localStorage |
| Deployment en *Crashed* | Error al arrancar | Deployments → View Logs; busca el primer error |
| `curl` backup → `401 Unauthorized` | Falta `BACKUP_TOKEN` o el valor no coincide | Variables → crear `BACKUP_TOKEN` y usar el mismo valor en el header |
| `curl` backup → `403 Forbidden` | Token ok pero cookie de sesión no-admin | Usa solo `-H "Authorization: Bearer ..."` sin cookies |
| Rate limit al registrar muchas cuentas | 20 registros / 15 min por IP | Esperar o subir el límite en `server/routes/auth.js` |

### Diagnóstico rápido en 3 clics

1. **Variables** → ¿está `DATABASE_PATH=/data/pockettools.db`?
2. **Settings → Volume** → ¿mount path `/data`?
3. **Deployments → View Logs** → ¿aparece `PocketTools listening`?

---

## 12. Checklist final

Marca cada casilla al terminar:

- [ ] Repo conectado: `force4win/mastertools` rama `main`
- [ ] Servicio creado desde **Deploy from GitHub repo**
- [ ] Volume `pockettools-data` montado en **`/data`**
- [ ] Variables: `NODE_ENV`, `DATABASE_PATH`, `TRUST_PROXY`, `BACKUP_TOKEN`
- [ ] Dominio generado (`*.up.railway.app`)
- [ ] `GET /health` → `{"ok":true,"db":"up"}`
- [ ] Registro + login funcionan
- [ ] Tras **Redeploy**, los datos persisten
- [ ] Contraseña de `root` cambiada
- [ ] Backup con `curl -X POST` descarga el `.db`
- [ ] Backup inicial descargado

---

## 13. Resumen de la topología final

```
Navegador
   │  HTTPS
   ▼
Railway (*.up.railway.app)
   │  proxy → PORT inyectado
   ▼
Servicio Node (Dockerfile → node server/index.js)
   │
   ├── /docs/*     → frontend estático (HTML/CSS/JS)
   ├── /api/*      → auth + datos por usuario
   ├── /health     → {"ok":true,"db":"up"}
   │
   └── Volume /data
          └── pockettools.db   (SQLite + WAL)
```

---

## 14. Lo que NO hay que subir al repo

El `.gitignore` ya los excluye; no los fuerces con `git add -f`:

- `.env` (secretos locales)
- `data/*.db` (base de datos local)
- `node_modules/`

En Railway, los secretos van en **Variables**, nunca en el código.
