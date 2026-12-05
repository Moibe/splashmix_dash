# splashmix-dash

App de generación de imágenes de `splashmix.ink` (hasta el 2026-12-05 vivía en `imagen.splashmix.ink`, que ahora es el sitio informativo). SvelteKit 2 + Svelte 5, adapter-node, pm2 en el droplet, puerto **5100**.

## Desarrollo

```bash
npm install
cp .env.example .env   # y llenarlo
npm run dev            # http://localhost:5100
npm run check          # svelte-check
```

## Cómo está armada

- La página ([src/routes/+page.svelte](src/routes/+page.svelte)) corre solo en el navegador (`ssr = false`): Firebase Auth, Firestore (usuarios, créditos, cuotas de proveedores) y pagos con Stripe Kraken.
- Lo que necesita una clave lo hace el servidor, en [src/routes/api](src/routes/api) con la lógica en [src/lib/server](src/lib/server):

  | Ruta | Qué hace |
  |---|---|
  | `GET /api/health` | Dice si hay clave de OpenAI y de qué cuentas hay token de HF, sin mostrarlos. |
  | `GET /api/proveedores` | Las cuentas de [src/lib/proveedores.js](src/lib/proveedores.js) que tienen `HF_TOKEN_<NOMBRE>`, en ese orden, y si hay `costo`. La página solo rota entre esas. |
  | `POST /api/clasificar` | `{prompt}` → etiquetas del prompt (OpenAI). |
  | `POST /api/estilos` | `{prompt}` → estilos artísticos (OpenAI). |
  | `POST /api/generar` | `{prompt, seed, randomize_seed, proveedor}` → `{url, seed}` con FLUX.2 y el token del proveedor. Sin cuota: 429 `motivo: "cuota_gpu"`. |
  | `POST /api/faceid` | multipart `cara`, `pose`, `prompt`, `proveedor` → `{url}` (data URL) con InstantID. |
  | `POST /api/registrar`, `/api/guardar-calificacion`, `/api/action`, `/api/funel-compra` | Bitácoras: generaciones y errores, estrellas, foto del usuario al rebasar un umbral y embudo de compra. |
  | `GET /api/admin/yo`, `/api/admin/datos`, `/api/admin/tokens`, `/api/admin/usuarios` | Visor en [/admin](src/routes/admin/+page.svelte), solo para los correos de `ADMIN_EMAILS`: las bitácoras, el uso de cada token de HF (tabla `uso_token`, que llenan `/api/generar` y `/api/faceid`) y la actividad de cada usuario (`?uids=a,b`, y `/api/admin/usuarios/<uid>` para su ficha). |

  Todas (salvo health y proveedores) exigen `Authorization: Bearer <token de Firebase>` y tienen un límite por usuario.
- Cuotas de GPU: cada cuenta de HF tiene en Firestore (proyecto `flux-ia-182`, `power/<cuenta>`) un contador `segundos` y una `recarga_diaria`. La página usa la primera cuenta con más de 12 s y le resta 12 s por imagen; el cron del repo `sulku_cuota` regresa el contador a su recarga una vez al día. Las dos cifras se fijan a mano en `/admin` → «Tokens de HF» → «Editar cuotas»; una cuenta sin `recarga_diaria` recibe la de las listas de `sulku_cuota` (1500 s o 210 s). El cron anota la hora de cada recarga en `ultima_recarga`, y el admin la muestra y marca como «atrasada» la cuenta que lleva más de 25 horas sin recargarse.
- Usuarios: `/admin` → «Usuarios» lista desde el navegador la colección `usuarios_ig` de Firestore (de 50 en 50, del registro más reciente al más antiguo; la búsqueda es por cómo empieza el correo o el nombre, o por uid exacto) y le agrega a cada uno lo que anotó la bitácora del servidor. Un clic abre su ficha con sus últimas imágenes y todo su documento. Solo lectura.
- Banderas: interruptores en Firestore (proyecto principal, colección `configuraciones`), descritos en [src/lib/banderas.js](src/lib/banderas.js) y cambiados desde `/admin` → «Banderas»: `stripe.amb_stripe` (a qué Stripe Kraken lleva el botón de comprar; se lee al abrir la página), `oferta.*` (los umbrales de ritmo, racha, prompts explícitos e imágenes por hora que disparan la oferta de compra; se leen en cada imagen), `avisos.*` (cada aviso informativo de la página: idioma, «Analizando prompt», tipo de prompt, estilos, estilo automático) y `verbose.verbose-prod` / `verbose-dev` (mensajes en la consola). Avisos y consola cambian al momento en las páginas abiertas. Si un campo no existe vale su valor por omisión.
- Nunca pongas una clave en una variable `VITE_`: se copia al JS público. Las claves van en el `.env` del servidor (`OPENAI_API_KEY`, `HF_TOKEN_<PROVEEDOR>`), ver [.env.example](.env.example).

## Base de datos

SQLite + Drizzle ([src/lib/server/db/schema.ts](src/lib/server/db/schema.ts)), archivo `local.db` junto a la app (o `DATABASE_URL`). Solo guarda bitácoras; la app nunca lee de ahí. `npm run db:generate` crea una migración tras cambiar el esquema, `npm run db:migrate` la aplica y `npm run db:studio` abre un visor. Sustituye al MariaDB de Opalstack (cuenta cerrada en 2026).

## Deploy

Push a `main` → GitHub Actions entra al droplet, aplica migraciones, construye y reinicia pm2 (`splashmix-dash`). El deploy se niega a arrancar si encuentra algo con forma de clave en el JS del navegador. nginx (repo `nx-routes`) manda el dominio a `127.0.0.1:5100`.
