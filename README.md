# PDF Size Reducer (Vite + React)

A browser‑only PDF compressor. Upload a PDF, set a target size (MB), and download the compressed result. Uses pdf.js to render pages and jsPDF to rebuild the file.

## Local setup

```bash
# 1) Install
npm i

# 2) Run dev server
npm run dev

# 3) Open the URL printed in your terminal
```

## Build

```bash
npm run build
npm run preview   # optional local preview
```

## Deploy options

### Vercel (recommended)
1. Create a new Git repo and push this project.
2. Go to vercel.com → **New Project** → import the repo.
3. Framework Preset: **Vite** (auto-detected). Build command: `vite build`, Output dir: `dist`.
4. Deploy.

### Netlify
1. New site → Import your repo.
2. Build command: `vite build` , Publish directory: `dist`.
3. Deploy.

### Static hosting
Run `npm run build` and upload the `dist/` folder to any static host.

## Notes
- Client-only approach rasterizes pages (lossy). Great for scans and sharing, but removes selectable text/links.
- If you need **vector-preserving** compression, add a server function that uses Ghostscript.

### Optional: Node script using Ghostscript (advanced)

```bash
# macOS (brew) install
brew install ghostscript
```

```js
// compress-pdf.js (Node script)
import { spawn } from 'node:child_process'

export async function compressPDF(inputPath, outputPath, quality = 'ebook') {
  // quality: screen | ebook | printer | prepress
  const args = [
    '-sDEVICE=pdfwrite',
    '-dCompatibilityLevel=1.6',
    '-dPDFSETTINGS=/' + quality,
    '-dDetectDuplicateImages=true',
    '-dCompressFonts=true',
    '-dDownsampleColorImages=true',
    '-dColorImageDownsampleType=/Bicubic',
    '-dColorImageResolution=110',
    '-dDownsampleGrayImages=true',
    '-dGrayImageDownsampleType=/Bicubic',
    '-dGrayImageResolution=110',
    '-dDownsampleMonoImages=true',
    '-dMonoImageDownsampleType=/Subsample',
    '-dMonoImageResolution=150',
    '-o', outputPath,
    inputPath,
  ]
  return new Promise((resolve, reject) => {
    const ps = spawn('gs', args)
    ps.on('error', reject)
    ps.on('close', (code) => (code === 0 ? resolve(true) : reject(new Error('Ghostscript failed'))))
  })
}
```
