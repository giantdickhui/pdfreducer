import React, { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { AlertCircle, Download, FileUp, Loader2, Trash2 } from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
// Use Vite ?url to get a worker URL string for pdf.js
// @ts-expect-error vite asset import
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import jsPDF from 'jspdf'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

export default function App() {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [targetMB, setTargetMB] = useState<number>(1.0)
  const [dpi, setDpi] = useState<number>(144)
  const [quality, setQuality] = useState<number>(0.8)
  const [processing, setProcessing] = useState<boolean>(false)
  const [progress, setProgress] = useState<number>(0)
  const [status, setStatus] = useState<string>('')
  const [outBlob, setOutBlob] = useState<Blob | null>(null)
  const [outSize, setOutSize] = useState<number>(0)

  function resetAll() {
    setPdfFile(null)
    setOutBlob(null)
    setProgress(0)
    setStatus('')
    setOutSize(0)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function rasterizeToPdf(arrayBuffer: ArrayBuffer, opts: { dpi: number; quality: number }) {
    // Clone the buffer so pdf.js can safely transfer it to its worker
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

      if (!built) {
        built = new jsPDF({ unit: 'pt', format: [viewport.width, viewport.height], compress: true, putOnlyUsedFonts: true })
      } else {
        built.addPage([viewport.width, viewport.height])
      }
      built.addImage(dataUrl, 'JPEG', 0, 0, viewport.width, viewport.height, undefined, 'FAST')

      setProgress(Math.round((p / totalPages) * 100))
      setStatus(`Rendering page ${p}/${totalPages}…`)

      canvas.width = 0
      canvas.height = 0
    }

    return built!.output('blob') as Blob
  }

  async function binarySearchQuality(file: File, targetBytes: number, startDpi: number) {
    let low = 0.3, high = 0.95
    let best: { blob: Blob; size: number; dpi: number; q: number } | null = null
    let dpiLocal = startDpi

    for (let attempt = 0; attempt < 6; attempt++) {
      const mid = (low + high) / 2
      setStatus(`Building at ${dpiLocal} DPI, quality ${(mid * 100).toFixed(0)}%…`)
      // Fresh buffer each attempt to avoid detached ArrayBuffer
      const buf = await file.arrayBuffer()
      const blob = await rasterizeToPdf(buf, { dpi: dpiLocal, quality: mid })
      const size = blob.size

      if (!best || (size <= targetBytes && size > (best?.size ?? 0))) {
        best = { blob, size, dpi: dpiLocal, q: mid }
      }

      if (size > targetBytes) {
        high = mid
      } else {
        low = mid
      }

      if (Math.abs(size - targetBytes) / targetBytes < 0.05) break
    }

    if (best && best.size > targetBytes * 1.15 && dpiLocal > 110) {
      dpiLocal = Math.floor(dpiLocal * 0.8)
      setStatus(`Output still large. Dropping DPI to ${dpiLocal} and retrying…`)
      return binarySearchQuality(file, targetBytes, dpiLocal)
    }

    return best
  }

  async function handleProcess() {
    if (!pdfFile) return
    setProcessing(true)
    setOutBlob(null)
    setOutSize(0)
    setProgress(0)

    try {
      const targetBytes = Math.max(50 * 1024, Math.floor(targetMB * 1024 * 1024))

      setStatus('Quick build with current DPI/quality to gauge size…')
      // Fresh buffer on first pass
      let blob = await rasterizeToPdf(await pdfFile.arrayBuffer(), { dpi, quality })

      if (blob.size > targetBytes) {
        setStatus('Optimizing to reach target size…')
        const best = await binarySearchQuality(pdfFile, targetBytes, dpi)
        if (best) {
          blob = best.blob
          setDpi(best.dpi)
          setQuality(Number(best.q.toFixed(2)))
        }
      }

      setOutBlob(blob)
      setOutSize(blob.size)
      setStatus('Done. You can download the compressed PDF.')
    } catch (e: any) {
      console.error(e)
      setStatus(`Error: ${e?.message || e}`)
    } finally {
      setProcessing(false)
      setProgress(100)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 p-6">
      <div className="max-w-4xl mx-auto">
        <motion.h1 initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="text-3xl md:text-4xl font-semibold tracking-tight text-slate-900 mb-2">
          PDF Size Reducer
        </motion.h1>
        <p className="text-slate-600 mb-6">Upload a PDF, choose a target size, and download a compressed version. Pages are rasterized (lossy) for big savings.</p>

        <div className="card">
          <div className="card-body space-y-6">
            <div className="grid md:grid-cols-3 gap-4 items-end">
              <div className="md:col-span-2">
                <label className="label">Upload PDF</label>
                <div className="flex gap-2 items-center mt-1">
                  <input ref={fileRef} type="file" accept="application/pdf" className="input" onChange={(e) => setPdfFile(e.target.files?.[0] || null)} />
                  {pdfFile && (
                    <button className="btn btn-secondary" onClick={resetAll}><Trash2 className="w-4 h-4"/>Clear</button>
                  )}
                </div>
                {pdfFile && (
                  <p className="small mt-1">Selected: <span className="font-medium text-slate-700">{pdfFile.name}</span> ({formatBytes(pdfFile.size)})</p>
                )}
              </div>

              <div>
                <label className="label">Target Size (MB)</label>
                <input type="number" min={0.05} step={0.05} value={targetMB} onChange={(e) => setTargetMB(parseFloat(e.target.value || '0'))} className="input mt-1"/>
                <p className="small mt-1">Minimum 0.05 MB (≈50 KB)</p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <div className="flex justify-between items-center">
                  <label className="label">Render DPI</label>
                  <span className="small">{dpi} dpi</span>
                </div>
                <input type="range" min={72} max={216} step={4} value={dpi} onChange={(e)=> setDpi(parseInt(e.target.value))} className="w-full"/>
                <p className="small mt-1">Higher DPI = larger file & sharper text. 72 dpi ≈ screen baseline.</p>
              </div>

              <div>
                <div className="flex justify-between items-center">
                  <label className="label">JPEG Quality</label>
                  <span className="small">{Math.round(quality*100)}%</span>
                </div>
                <input type="range" min={30} max={95} step={1} value={Math.round(quality*100)} onChange={(e)=> setQuality(parseInt(e.target.value)/100)} className="w-full"/>
                <p className="small mt-1">Optimizer may adjust this to meet your target.</p>
              </div>
            </div>

            <div className="space-y-3">
              {processing && (
                <div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div className="h-2 bg-slate-900" style={{ width: `${progress}%`}} />
                  </div>
                  <p className="small mt-2">{status}</p>
                </div>
              )}

              {!processing && status && (
                <div className="text-xs text-slate-600 flex items-center gap-2"><AlertCircle className="w-3.5 h-3.5"/>{status}</div>
              )}

              <div className="flex flex-wrap gap-3">
                <button onClick={handleProcess} disabled={!pdfFile || processing} className={`btn ${processing ? 'btn-secondary' : 'btn-primary'}`}>
                  {processing ? <Loader2 className="w-4 h-4 animate-spin"/> : <FileUp className="w-4 h-4"/>}
                  {processing ? 'Processing…' : 'Compress PDF'}
                </button>

                {outBlob && (
                  <a
                    href={URL.createObjectURL(outBlob)}
                    download={(pdfFile?.name?.replace(/\.pdf$/i, '') || 'compressed') + `_${(targetMB)}MB.pdf`}
                    className="btn btn-primary"
                  >
                    <Download className="w-4 h-4"/> Download ({formatBytes(outSize)})
                  </a>
                )}
              </div>
            </div>

            <div className="rounded-xl border p-4 bg-slate-50">
              <p className="text-sm font-medium text-slate-800">Notes & Tips</p>
              <ul className="list-disc ml-5 mt-2 text-sm text-slate-600 space-y-1">
                <li>Converts each page to an image (lossy). Vectors, selectable text, and links are flattened.</li>
                <li>For vector-preserving compression, add a server route with Ghostscript (see README).</li>
                <li>Large PDFs (200+ pages) may be heavy in the browser—lower DPI if needed.</li>
              </ul>
            </div>
          </div>
        </div>

        <footer className="text-[11px] text-slate-400 mt-6">Built with pdf.js and jsPDF. All processing happens in your browser.</footer>
      </div>
    </div>
  )
}
