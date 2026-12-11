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
  | `POST /api/generar` | `{prompt, seed, randomize_seed, proveedor}` → `{url, seed}` con FLUX.2 y el token del proveedor. Sin cuota: 429 `motivo: "cuota_gpu"`. Sin cuenta, además `{gratis}` (ver abajo). |
  | `GET /api/gratis` | Cuántas imágenes gratis le quedan a quien no tiene cuenta y, en `reto`, si antes le toca la verificación anti-robots. Atiende sin sesión o con la anónima. |
  | `POST /api/gratis/reto` | `{token}` del widget de Turnstile → la sesión anónima queda verificada. 403 `motivo: "reto"` si Cloudflare lo rechaza. |
  | `POST /api/faceid` | multipart `cara`, `pose`, `prompt`, `proveedor` → `{url}` (data URL) con InstantID. |
  | `POST /api/faceid-comparar` | multipart `cara`, `pose`, `prompt`, `proveedor`, `modelo` (`pulid` \| `flux2` \| `realvis`) → `{url}`, solo administradores: la comparación de Face ID. PuLID-FLUX (`PULID_SPACE`, por omisión `yanze/PuLID-FLUX`) solo usa la cara; FLUX.2 (`FLUX_SPACE`) recibe las dos fotos como referencia y una indicación en inglés después del prompt; `realvis` es el mismo InstantID con RealVisXL V5.0 de modelo base (`FACEID_REALVIS_SPACE`, por omisión `Moibe/InstantID2-RealVis`, un duplicado de `Moibe/InstantID2-Models` con la variable `BASE_MODEL` del Space). |
  | `POST /api/comparar` | `{prompt, seed, randomize_seed, proveedor, modo}` → `{url, seed, prompt}` con FLUX.3 Image Klein (`FLUX3_SPACE`), solo administradores: la segunda imagen de la comparación con FLUX.2. Su Space siempre reescribe el prompt salvo que termine en una tabla de cajas; con `modo: 'tal_cual'` se le agrega una (la escena al centro, con el mismo texto) para que no lo haga. `prompt` trae el que usó. En `/api/generar`, `reescribir: true` (solo administradores) prende el prompt upsampling de FLUX.2. |
  | `POST /api/comparar-pro` | `{prompt, modo}` → `{url, modelo, prompt}` con FLUX.3 Image por fal.ai (`FAL_KEY`, `FAL_FLUX3_MODELO`, por omisión `fal-ai/flux-3.1-image`), solo administradores: la tercera imagen de la comparación, de pago. `modo: 'reescrito'` prende su `enable_prompt_expansion`. Sin `FAL_KEY` responde 503 con motivo `sin_fal`. |
  | `POST /api/registrar`, `/api/guardar-calificacion`, `/api/action`, `/api/funel-compra` | Bitácoras: generaciones y errores, estrellas, foto del usuario al rebasar un umbral y embudo de compra. |
  | `GET /api/admin/yo`, `/api/admin/datos`, `/api/admin/tokens`, `/api/admin/usuarios` | Visor en [/admin](src/routes/admin/+page.svelte), solo para los correos de `ADMIN_EMAILS`: las bitácoras, el uso de cada token de HF (tabla `uso_token`, que llenan `/api/generar`, `/api/faceid`, `/api/comparar` y `/api/faceid-comparar`) y la actividad de cada usuario (`?uids=a,b`, y `/api/admin/usuarios/<uid>` para su ficha). |
  | `GET`/`POST /api/admin/gratis` | Las imágenes gratis de hoy y sus ajustes, las de cada visitante (`{por_visitante}`) y el tope diario (`{tope_diario}`), para «Banderas». Con `{reiniciar_conexion: true}`, lo creado sin cuenta desde la conexión del administrador deja de contar (para volver a probar como visitante nuevo). |

  Todas (salvo health, proveedores y gratis) exigen `Authorization: Bearer <token de Firebase>` y tienen un límite por usuario. La sesión anónima solo entra a generar, clasificar, estilos y las bitácoras de generación; las demás le piden entrar con Google (403 `motivo: "cuenta"`).
- Imágenes gratis sin cuenta ([src/lib/server/gratis.ts](src/lib/server/gratis.ts)): quien llega sin iniciar sesión puede crear unas cuantas imágenes de por vida, con una sesión anónima de Firebase que se abre al pulsar «Crear»; cada conexión, 3 al día; y entre todos, un tope diario. Las de cada visitante y el tope se fijan en `/admin` → «Banderas» (3 y 100 por omisión; cualquiera de los dos en 0 las apaga), y con las de cada visitante crecen sus consultas a OpenAI y sus filas en la bitácora. Los días van de medianoche a medianoche en la Ciudad de México. El servidor aparta cada imagen antes de llamar al Space y solo cuenta las que salen bien; sin cuenta nunca se usa `costo`. Al entrar con Google, la sesión anónima pasa a ser esa cuenta con el mismo uid ([src/lib/entrar.js](src/lib/entrar.js)). Para la página, la sesión anónima no es un usuario: no tiene documento en Firestore, créditos, oferta de compra ni FaceID. La IP sale de `X-Real-IP`, que pone nginx. Verificación anti-robots ([src/lib/server/reto.ts](src/lib/server/reto.ts)): con `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` en el `.env` y su interruptor de «Banderas» encendido, el visitante pasa el Turnstile de Cloudflare una vez, antes de su primera imagen ([src/lib/reto.js](src/lib/reto.js)); sin eso, generar, clasificar y estilos le responden 403 `motivo: "reto"`. Si Cloudflare no contesta se le deja pasar. `/api/health` dice en `turnstile` si están las llaves.
- Cuotas de GPU: cada cuenta de HF tiene en Firestore (proyecto `flux-ia-182`, `power/<cuenta>`) un contador `segundos` y una `recarga_diaria`. La página usa la primera cuenta con más de 12 s y le resta 12 s por imagen; el cron del repo `sulku_cuota` regresa el contador a su recarga una vez al día. Las dos cifras se fijan a mano en `/admin` → «Tokens de HF» → «Editar cuotas»; una cuenta sin `recarga_diaria` recibe la de las listas de `sulku_cuota` (1500 s o 210 s). El cron anota la hora de cada recarga en `ultima_recarga`, y el admin la muestra y marca como «atrasada» la cuenta que lleva más de 25 horas sin recargarse.
- Usuarios: `/admin` → «Usuarios» lista desde el navegador la colección `usuarios_ig` de Firestore (de 50 en 50, del registro más reciente al más antiguo; la búsqueda es por cómo empieza el correo o el nombre, o por uid exacto) y le agrega a cada uno lo que anotó la bitácora del servidor. Un clic abre su ficha con sus últimas imágenes y todo su documento. Solo lectura.
- Banderas: interruptores en Firestore (proyecto principal, colección `configuraciones`), descritos en [src/lib/banderas.js](src/lib/banderas.js) y cambiados desde `/admin` → «Banderas»: `stripe.amb_stripe` (a qué Stripe Kraken lleva el botón de comprar; se lee al abrir la página), `oferta.*` (los umbrales de ritmo, racha, prompts explícitos e imágenes por hora que disparan la oferta de compra; se leen en cada imagen), `avisos.*` (cada aviso informativo de la página: ventana de bienvenida, imágenes gratis que quedan, idioma, «Analizando prompt», tipo de prompt, estilos, estilo automático; y `avisos.faceid`, que muestra u oculta la pestaña Face ID, apagada mientras nadie la prenda; y `avisos.comparar_flux3` (`no` | `tal_cual` | `reescrito`), que a los administradores les genera cada prompt también con FLUX.3 Klein y les muestra las dos imágenes lado a lado: con el prompt sin reescribir en los dos, o reescrito por el Space de cada uno; con `avisos.comparar_flux3_pro` sale además una tercera, FLUX.3 Image por fal.ai, de pago; y `avisos.faceid_pulid` / `avisos.faceid_flux2` / `avisos.faceid_realvis`, que en Face ID les muestran a los administradores la misma petición con PuLID-FLUX, con FLUX.2 y con InstantID sobre RealVisXL junto a la de InstantID) y `verbose.verbose-prod` / `verbose-dev` (mensajes en la consola). Avisos y consola cambian al momento en las páginas abiertas. Si un campo no existe vale su valor por omisión. La excepción son los ajustes de imágenes gratis (por visitante, tope diario y verificación anti-robots), que viven en la SQLite del servidor (tabla `ajuste`) para que solo los cambie un administrador.
- Nunca pongas una clave en una variable `VITE_`: se copia al JS público. Las claves van en el `.env` del servidor (`OPENAI_API_KEY`, `HF_TOKEN_<PROVEEDOR>`), ver [.env.example](.env.example).

## Base de datos

SQLite + Drizzle ([src/lib/server/db/schema.ts](src/lib/server/db/schema.ts)), archivo `local.db` junto a la app (o `DATABASE_URL`). Guarda bitácoras y, desde las imágenes gratis, lo que la app sí consulta para decidir: lo que gastó cada visitante sin cuenta (`uso_gratis`) y los ajustes de las imágenes gratis (`ajuste`). `npm run db:generate` crea una migración tras cambiar el esquema, `npm run db:migrate` la aplica y `npm run db:studio` abre un visor. Sustituye al MariaDB de Opalstack (cuenta cerrada en 2026).

## Deploy

Push a `main` → GitHub Actions entra al droplet, aplica migraciones, construye y reinicia pm2 (`splashmix-dash`). El deploy se niega a arrancar si encuentra algo con forma de clave en el JS del navegador. Corre uno a la vez: si llega otro mientras tanto, espera a que termine el que va. nginx (repo `nx-routes`) manda el dominio a `127.0.0.1:5100`.
