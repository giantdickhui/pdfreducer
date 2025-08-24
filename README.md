# PDF Size Reducer (Vite + React) — Fixed Build

This version includes:
- **@vitejs/plugin-react** in devDependencies (Vercel build fix)
- **Node engines >=18**
- **Detached ArrayBuffer fix** (fresh buffer each attempt + cloned buffer before feeding pdf.js)

## Run locally

```bash
npm i
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Deploy: GitHub → Vercel (simplest)

1. **Push to GitHub**

```bash
git init
git add .
git commit -m "init fixed"
git branch -M main
git remote add origin https://github.com/<you>/pdf-size-reducer-vite-fixed.git
git push -u origin main
```

2. **Import to Vercel**
- Vercel → New Project → Import GitHub repo
- Build Command: `npm run build`
- Output Directory: `dist`
- Deploy

(If the app is in a **subfolder**, set that as the Root Directory in Vercel.)

## Notes
- Client-only approach rasterizes pages (lossy). For vector-preserving compression, add a server route that uses Ghostscript.
