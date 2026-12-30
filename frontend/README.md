# Rikskartan — frontend

React 19 + Vite, MapLibre GL for the map, D3 for charts, Tailwind + Radix for UI.

```bash
npm run dev       # http://localhost:5173
npm run build     # type-check + production build
npm run lint
npm test          # the SCB datasets on recorded answers
```

Expects the FastAPI backend on port 3001 and the boundary tiles in `../data/tiles/`
(`scripts/restore_geodata.sh` fetches them); the dev and preview servers serve the
tiles themselves, as `vite.config.ts` shows.

Where things live is documented in the repository `CLAUDE.md` (Frontend
Structure). Every on-screen number goes through `src/utils/format.ts`.
