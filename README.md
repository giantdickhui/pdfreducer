# PDF & Image Size Reducer (Vite + React)

- **User-friendly UI** with tabs & dropzones
- **PDF**: enter size limit only (MB); app auto‑tunes DPI + JPEG quality
- **Images**: enter per‑image size limit; app auto‑searches quality and downscales if needed (WebP for transparency)

## Local run
```bash
npm i
npm run dev
```

## Build
```bash
npm run build
npm run preview
```

## Deploy (GitHub → Vercel)
- Push this folder to GitHub.
- Import the repo in Vercel.
- Build: `npm run build`  •  Output: `dist`

Node 18+ recommended. `@vitejs/plugin-react` already included.
