# splashmix-dash

App de generación de imágenes de `imagen.vibradual.com` (y `imagen.splashmix.ink`). SvelteKit 2 + Svelte 5, adapter-node, pm2 en el droplet, puerto **5100**.

## Desarrollo

```bash
npm install
cp .env.example .env   # y llenarlo
npm run dev            # http://localhost:5100
npm run check          # svelte-check
```

## Cómo está armada

- La página ([src/routes/+page.svelte](src/routes/+page.svelte)) corre solo en el navegador (`ssr = false`): Firebase Auth, Firestore, cuotas de proveedores, pagos con Stripe Kraken y registro en la API de MariaDB (`VITE_API_URL`).
- Lo que necesita una clave lo hace el servidor, en [src/routes/api](src/routes/api) con la lógica en [src/lib/server](src/lib/server):

  | Ruta | Qué hace |
  |---|---|
  | `GET /api/health` | Dice si hay clave de OpenAI y cuántos tokens de HF hay, sin mostrarlos. |
  | `POST /api/clasificar` | `{prompt}` → etiquetas del prompt (OpenAI). |
  | `POST /api/estilos` | `{prompt}` → estilos artísticos (OpenAI). |
  | `POST /api/generar` | `{prompt, seed, randomize_seed, proveedor}` → `{url, seed}` con FLUX.2 y el token del proveedor. Sin cuota: 429 `motivo: "cuota_gpu"`. |
  | `POST /api/faceid` | multipart `cara`, `pose`, `prompt`, `proveedor` → `{url}` (data URL) con InstantID. |

  Todas (salvo health) exigen `Authorization: Bearer <token de Firebase>` y tienen un límite por usuario.
- Nunca pongas una clave en una variable `VITE_`: se copia al JS público. Las claves van en el `.env` del servidor (`OPENAI_API_KEY`, `HF_TOKEN_<PROVEEDOR>`), ver [.env.example](.env.example).

## Deploy

Push a `main` → GitHub Actions entra al droplet, construye y reinicia pm2 (`splashmix-dash`). El deploy se niega a arrancar si encuentra algo con forma de clave en el JS del navegador. nginx (repo `nx-routes`) manda los dos dominios a `127.0.0.1:5100`.

`scripts/` tiene migraciones sueltas de Firestore a MariaDB (`npm run migrate`).
