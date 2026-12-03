# Splashmix Dash — Svelte app (scaffold)

This repository was intentionally empty. I scaffolded a minimal Vite + Svelte app so you can start developing quickly.

Quick start (Windows PowerShell):

```powershell
npm install
npm run dev
```

Open http://localhost:5173 (default Vite port) in your browser.

Files of interest:
- `index.html` — app entry
- `src/main.js` — client bootstrap
- `src/App.svelte` — main component
- `vite.config.js`, `svelte.config.js` — build tooling
- `package.json` — scripts and dependencies

Env setup:
- Copy [.env.example](.env.example) to [.env](.env) and fill values.
- Never put a secret key in [.env](.env): every `VITE_` variable is inlined into the public JS bundle.
- Image generation, FaceID, prompt classification and style detection go through the intermediate server `splashmix-proxy` (HF Space `Moibe/splashmix-proxy`), which holds the OpenAI and Hugging Face keys as Space secrets. Set `VITE_PROXY_URL` to point at a local copy.
- The deploy workflow reads the server's [.env](.env) before building and refuses to publish a bundle that contains something shaped like an OpenAI or HF key.

Next steps I can do for you:
- Switch to SvelteKit or add TypeScript
- Add a CSS framework (Tailwind, Bootstrap)
- Add testing (Vitest) and CI workflow

Tell me which direction you prefer and I'll proceed.
