# ARTWORLD_client

Multi-user 2D art-making web game for kids (Svelte 4 + Phaser 3.87 + Nakama + Vite 6).

## Architecture & Feature Docs

Read [`docs_files_md/ai-docs/index.md`](docs_files_md/ai-docs/index.md) before exploring or modifying code. It contains the `src/` map, architectural invariants, and a pointer table to per-feature guides (`01`–`08`) covering routing/Phaser bridge, Nakama/storage, worlds/scenes, player/multiplayer, user homes, art apps/challenges, social UI/i18n, and auth/admin/moderation.

## Critical Repo Guardrails

- **Generated files**: `manageNpmScripts.js` overwrites `src/nakama.svelte` and `.env` on every `npm run dev | build*`, and `src/version.js` overwrites `src/version_dev.js`. Edit `src/nakama_dev.svelte`, `src/nakama_production.svelte`, or `.env.*` instead.
- **Documentation source**: Edit Markdown in `docs_files_md/`; `docs/` is generated HTML output (`mkdocs.yml` sets `docs_dir: 'docs_files_md'`, `site_dir: 'docs'`).
- **Build output**: Vite builds into `public/` with `emptyOutDir: false` to preserve `public/assets/`.
- **Coordinates**: URLs, Nakama storage, `SCENE_INFO`, and Svelte stores use Artworld coordinates (origin at center, Y-up); Phaser uses top-left Y-down. Convert with `src/routes/game/class/CoordinatesTranslator.js`.
