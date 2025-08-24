// App.tsx
import React, { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Download, FileUp, Images, Loader2, Trash2, FileText } from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
// Vite-style worker URL for dev/build
// @ts-expect-error vite asset import
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import jsPDF from 'jspdf'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

type ImageResult = { name: string; blob: Blob; size: number }
type PdfResult = { name: string; blob: Blob; size: number }

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

function useDropzone(acceptPattern: RegExp) {
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return [] as File[]
    return Array.from(files).filter(f => acceptPattern.test(f.type))
  }

  const zone = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragOver(true) },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragOver(false) },
  }

  return { dragOver, inputRef, onFiles, zone }
}

async function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => b ? resolve(b) : reject(new Error('toBlob failed')), type, quality)
  })
}

async function drawToCanvas(imgBitmap: ImageBitmap, scale = 1): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(imgBitmap.width * scale))
  canvas.height = Math.max(1, Math.floor(imgBitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(imgBitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function compressImageToTarget(file: File, targetBytes: number, keepAlpha = true): Promise<ImageResult> {
  const bitmap = await createImageBitmap(file)
  let mime: string = keepAlpha ? 'image/webp' : 'image/jpeg'

  if (file.size <= targetBytes) {
    return { name: file.name, blob: file, size: file.size }
  }

  let scale = 1.0
  const minScale = 0.35
  let best: Blob | null = null

  while (scale >= minScale) {
    const canvas = await drawToCanvas(bitmap, scale)
    let low = 0.3, high = 0.95
    for (let i = 0; i < 7; i++) {
      const q = (low + high) / 2
      const blob = await toBlob(canvas, mime, q)
      const size = blob.size
      if (!best || (size <= targetBytes && size > best.size)) best = blob
      if (Math.abs(size - targetBytes) / targetBytes < 0.05) { best = blob; break }
      if (size > targetBytes) high = q; else low = q
    }
    if (best && best.size <= targetBytes) break
    scale *= 0.85
  }

  const out = best ?? await toBlob(await drawToCanvas(bitmap, scale), mime, 0.8)
  return { name: file.name, blob: out, size: out.size }
}

async function rasterizeToPdf(arrayBuffer: ArrayBuffer, opts: { dpi: number; quality: number }, onProgress?: (p: number, label: string) => void) {
  const data = new Uint8Array(arrayBuffer.slice(0))
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const totalPages = pdf.numPages
  let built: jsPDF | null = null

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: opts.dpi / 72 })
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: false }) as CanvasRenderingContext2D
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    const dataUrl = canvas.toDataURL('image/jpeg', opts.quality)
    if (!built) built = new jsPDF({ unit: 'pt', format: [viewport.width, viewport.height], compress: true, putOnlyUsedFonts: true })
    else built.addPage([viewport.width, viewport.height])
    built.addImage(dataUrl, 'JPEG', 0, 0, viewport.width, viewport.height, undefined, 'FAST')
    onProgress?.(Math.round((p / totalPages) * 100), `Rendering page ${p}/${totalPages}…`)
    canvas.width = 0; canvas.height = 0
  }
  return built!.output('blob') as Blob
}

async function autoCompressPdfToLimit(file: File, targetBytes: number, onStatus?: (s: string) => void, onProgress?: (p: number, label: string) => void): Promise<PdfResult> {
  const dpiCandidates = [168, 144, 120, 110, 96, 84]
  let best: Blob | null = null
  for (const dpi of dpiCandidates) {
    let low = 0.3, high = 0.95
    for (let attempt = 0; attempt < 6; attempt++) {
      const q = (low + high) / 2
      onStatus?.(`Building at ${dpi} DPI, quality ${(q * 100).toFixed(0)}%…`)
      const blob = await rasterizeToPdf(await file.arrayBuffer(), { dpi, quality: q }, onProgress)
      const size = blob.size
      if (!best || (size <= targetBytes && size > best.size)) best = blob
      if (Math.abs(size - targetBytes) / targetBytes < 0.05) return { name: file.name, blob, size }
      if (size > targetBytes) high = q; else low = q
    }
    if (best && best.size <= targetBytes) break
  }
  const out = best ?? await rasterizeToPdf(await file.arrayBuffer(), { dpi: 110, quality: 0.7 }, onProgress)
  return { name: file.name, blob: out, size: out.size }
}

export default function App() {
  const [tab, setTab] = useState<'pdf' | 'img'>('pdf')
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfLimitMB, setPdfLimitMB] = useState<number>(1.0)
  const [pdfOut, setPdfOut] = useState<PdfResult | null>(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfProgress, setPdfProgress] = useState(0)
  const [pdfStatus, setPdfStatus] = useState('')

  const [imgFiles, setImgFiles] = useState<File[]>([])
  const [imgLimitMB, setImgLimitMB] = useState<number>(0.5)
  const [keepAlpha, setKeepAlpha] = useState<boolean>(true)
  const [imgBusy, setImgBusy] = useState(false)
  const [imgResults, setImgResults] = useState<ImageResult[]>([])

  const pdfDrop = useDropzone(/^application\/pdf$/)
  const imgDrop = useDropzone(/^image\//)

  const onPdfInput = (files: FileList | null) => {
    const arr = pdfDrop.onFiles(files)
    if (arr.length === 0) return
    setPdfFile(arr[0]); setPdfOut(null)
  }
  const onImgInput = (files: FileList | null) => {
    const arr = imgDrop.onFiles(files)
    if (arr.length === 0) return
    setImgFiles(arr); setImgResults([])
  }

  const handlePdfProcess = async () => {
    if (!pdfFile) return
    setPdfBusy(true); setPdfStatus(''); setPdfProgress(0); setPdfOut(null)
    try {
      const target = Math.max(40*1024, Math.floor(pdfLimitMB * 1024 * 1024))
      const res = await autoCompressPdfToLimit(pdfFile, target, setPdfStatus, (p)=> setPdfProgress(p))
      setPdfOut(res); setPdfStatus('Done.')
    } catch (e: any) {
      console.error(e); setPdfStatus(`Error: ${e?.message || e}`)
    } finally {
      setPdfBusy(false)
    }
  }

  const handleImgProcess = async () => {
    if (imgFiles.length === 0) return
    setImgBusy(true); setImgResults([])
    try {
      const target = Math.max(20*1024, Math.floor(imgLimitMB * 1024 * 1024))
      const res: ImageResult[] = []
      for (const f of imgFiles) {
        res.push(await compressImageToTarget(f, target, keepAlpha))
      }
      setImgResults(res)
    } catch (e: any) {
      console.error(e)
    } finally {
      setImgBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <motion.h1 initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="text-3xl md:text-4xl font-semibold tracking-tight text-slate-900">
          PDF & Image Size Reducer
        </motion.h1>
        <p className="text-slate-600">Upload files, set a size limit, and download compressed results. Everything runs locally in your browser.</p>

        <div className="flex gap-2">
          <button onClick={()=> setTab('pdf')} className={`tab ${tab==='pdf' ? 'tab-active' : 'tab-inactive'}`}><FileText className="w-4 h-4 mr-1 inline"/> PDF</button>
          <button onClick={()=> setTab('img')} className={`tab ${tab==='img' ? 'tab-active' : 'tab-inactive'}`}><Images className="w-4 h-4 mr-1 inline"/> Images</button>
        </div>

        {tab === 'pdf' ? (
          <div className="card">
            <div className="card-body space-y-6">
              <div
                className={`dropzone`}
                onDragOver={pdfDrop.zone.onDragOver}
                onDragLeave={pdfDrop.zone.onDragLeave}
                onDrop={(e)=> { pdfDrop.zone.onDrop(e); onPdfInput(e.dataTransfer.files) }}
              >
                <div className="space-y-2">
                  <p className="font-medium text-slate-800">Drop your PDF here</p>
                  <p className="small">or</p>
                  <button className="btn btn-secondary" onClick={()=> pdfDrop.inputRef.current?.click()}><FileUp className="w-4 h-4"/> Choose PDF</button>
                  <input ref={pdfDrop.inputRef} type="file" accept="application/pdf" className="hidden" onChange={(e)=> onPdfInput(e.target.files)} />
                </div>
              </div>

              {pdfFile && (
                <div className="flex items-center justify-between rounded-xl border p-3 bg-white">
                  <div className="text-sm text-slate-700"><span className="font-medium">{pdfFile.name}</span> <span className="small ml-2">({formatBytes(pdfFile.size)})</span></div>
                  <button className="btn btn-secondary" onClick={()=> { setPdfFile(null); setPdfOut(null) }}><Trash2 className="w-4 h-4"/> Clear</button>
                </div>
              )}

              <div className="grid md:grid-cols-3 gap-4 items-end">
                <div className="md:col-span-2">
                  <label className="label">File size limit (MB)</label>
                  <input type="number" min={0.05} step={0.05} value={pdfLimitMB} onChange={(e)=> setPdfLimitMB(parseFloat(e.target.value || '0'))} className="input mt-1"/>
                  <p className="small mt-1">We’ll auto-adjust DPI & JPEG quality to get as close as possible.</p>
                </div>
                <div className="flex gap-3 md:justify-end">
                  <button disabled={!pdfFile || pdfBusy} onClick={handlePdfProcess} className={`btn ${pdfBusy ? 'btn-secondary' : 'btn-primary'}`}>
                    {pdfBusy ? <Loader2 className="w-4 h-4 animate-spin"/> : <FileText className="w-4 h-4"/>}
                    {pdfBusy ? 'Compressing…' : 'Compress PDF'}
                  </button>
                </div>
              </div>

              {pdfBusy && (
                <div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div className="h-2 bg-slate-900" style={{ width: `${pdfProgress}%`}} />
                  </div>
                  <p className="small mt-2">{pdfStatus}</p>
                </div>
              )}

              {!pdfBusy && pdfOut && (
                <div className="rounded-xl border p-4 bg-slate-50 flex items-center justify-between">
                  <div className="text-sm text-slate-700">
                    <div className="font-medium">Compressed</div>
                    <div className="small">{formatBytes(pdfOut.size)}</div>
                  </div>
                  <a
                    href={URL.createObjectURL(pdfOut.blob)}
                    download={(pdfFile?.name?.replace(/\.pdf$/i, '') || 'compressed') + `_${pdfLimitMB}MB.pdf`}
                    className="btn btn-primary"
                  >
                    <Download className="w-4 h-4"/> Download
                  </a>
                </div>
              )}

              <div className="rounded-xl border p-4 bg-slate-50">
                <p className="text-sm font-medium text-slate-800">How it works</p>
                <ul className="list-disc ml-5 mt-2 text-sm text-slate-600 space-y-1">
                  <li>Converts each page to an image inside the PDF (lossy) to reduce size.</li>
                  <li>Tries multiple quality levels and lowers DPI stepwise until near the limit.</li>
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="card">
            <div className="card-body space-y-6">
              <div
                className={`dropzone`}
                onDragOver={imgDrop.zone.onDragOver}
                onDragLeave={imgDrop.zone.onDragLeave}
                onDrop={(e)=> { imgDrop.zone.onDrop(e); onImgInput(e.dataTransfer.files) }}
              >
                <div className="space-y-2">
                  <p className="font-medium text-slate-800">Drop your images (JPG/PNG/WebP) here</p>
                  <p className="small">or</p>
                  <button className="btn btn-secondary" onClick={()=> imgDrop.inputRef.current?.click()}><FileUp className="w-4 h-4"/> Choose Images</button>
                  <input ref={imgDrop.inputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e)=> onImgInput(e.target.files)} />
                </div>
              </div>

              {imgFiles.length > 0 && (
                <div className="rounded-xl border p-3 bg-white flex items-center justify-between flex-wrap gap-2">
                  <div className="text-sm text-slate-700 flex flex-wrap gap-2">
                    {imgFiles.slice(0,6).map((f, i)=>(<span key={i} className="badge">{f.name} · {formatBytes(f.size)}</span>))}
                    {imgFiles.length > 6 && (<span className="badge">+{imgFiles.length - 6} more</span>)}
                  </div>
                  <button className="btn btn-secondary" onClick={()=> { setImgFiles([]); setImgResults([]) }}><Trash2 className="w-4 h-4"/> Clear</button>
                </div>
              )}

              <div className="grid md:grid-cols-3 gap-4 items-end">
                <div className="md:col-span-2 space-y-2">
                  <div>
                    <label className="label">Size limit per image (MB)</label>
                    <input type="number" min={0.05} step={0.05} value={imgLimitMB} onChange={(e)=> setImgLimitMB(parseFloat(e.target.value || '0'))} className="input mt-1"/>
                  </div>
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={keepAlpha} onChange={(e)=> setKeepAlpha(e.target.checked)} />
                    Keep transparency (use WebP if needed)
                  </label>
                </div>
                <div className="flex gap-3 md:justify-end">
                  <button disabled={imgFiles.length===0 || imgBusy} onClick={async ()=>{await handleImgProcess()}} className={`btn ${imgBusy ? 'btn-secondary' : 'btn-primary'}`}>
                    {imgBusy ? <Loader2 className="w-4 h-4 animate-spin"/> : <Images className="w-4 h-4"/>}
                    {imgBusy ? 'Compressing…' : 'Compress Images'}
                  </button>
                </div>
              </div>

              {imgResults.length > 0 && (
                <div className="space-y-3">
                  {imgResults.map((r, i)=>(
                    <div key={i} className="rounded-xl border p-3 bg-slate-50 flex items-center justify-between flex-wrap gap-2">
                      <div className="text-sm text-slate-700"><span className="font-medium">{r.name}</span> <span className="small ml-2">{formatBytes(r.size)}</span></div>
                      <a
                        href={URL.createObjectURL(r.blob)}
                        download={(r.name.replace(/\.(jpe?g|png|webp)$/i, '') || 'image') + `_compressed` + (keepAlpha ? '.webp' : '.jpg')}
                        className="btn btn-primary"
                      ><Download className="w-4 h-4"/> Download</a>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border p-4 bg-slate-50">
                <p className="text-sm font-medium text-slate-800">How it works</p>
                <ul className="list-disc ml-5 mt-2 text-sm text-slate-600 space-y-1">
                  <li>Binary-searches quality; if still too big, downscales stepwise.</li>
                  <li>Uses WebP when keeping transparency; JPEG when not.</li>
                  <li>All processing happens locally in your browser.</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        <footer className="text-[11px] text-slate-400">Built with pdf.js, jsPDF, and Canvas. No files leave your device.</footer>
      </div>
    </div>
  )
}
