import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import SignatureCanvas from 'react-signature-canvas'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

/** Served from `public/sample.pdf` — avoids cross-origin + X-Frame-Options issues with remote demos. */
function samplePdfPath(): string {
  const base = import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}sample.pdf`
}

const pdfDocumentOptions = {
  cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjs.version}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `https://unpkg.com/pdfjs-dist@${pdfjs.version}/standard_fonts/`,
  /** 0 = ERRORS only — avoids noisy XRef recovery warnings for PDFs that still render. */
  verbosity: 0,
}

function initialRemotePdfUrl(): string | null {
  const params = new URLSearchParams(window.location.search)
  const q = params.get('pdf')
  if (q) {
    try {
      const decoded = decodeURIComponent(q)
      if (/^https?:\/\//i.test(decoded)) return decoded
    } catch {
      /* ignore */
    }
  }
  const env = import.meta.env.VITE_SIGNING_PDF_URL?.trim()
  if (env && /^https?:\/\//i.test(env)) return env
  return null
}

function isPdfFile(file: File): boolean {
  if (file.type === 'application/pdf') return true
  return file.name.toLowerCase().endsWith('.pdf')
}

function filenameFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname
    const seg = path.split('/').pop()
    return seg && seg.length > 0 ? decodeURIComponent(seg) : 'Document'
  } catch {
    return 'Document'
  }
}

/** Cross-origin PDF URLs are often blocked inside iframes (X-Frame-Options / CSP). */
function canEmbedPdfInIframe(src: string): boolean {
  if (src.startsWith('blob:')) return true
  if (src.startsWith('/')) return true
  try {
    return new URL(src, window.location.href).origin === window.location.origin
  } catch {
    return false
  }
}

function App() {
  const [remotePdfUrl] = useState<string | null>(initialRemotePdfUrl)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [uploadedBuffer, setUploadedBuffer] = useState<ArrayBuffer | null>(null)
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null)
  const bufferLoadSeq = useRef(0)

  const [numPages, setNumPages] = useState(0)
  const [iframeFallbackKey, setIframeFallbackKey] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null)
  const [signedDate, setSignedDate] = useState('')

  const previewRef = useRef<HTMLDivElement>(null)
  const [pageWidth, setPageWidth] = useState(560)
  const sigRef = useRef<SignatureCanvas>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isDocumentLocked = uploadedFile !== null || remotePdfUrl !== null
  const bufferLoading = Boolean(uploadedFile) && !uploadedBuffer

  const stringDocumentSource = remotePdfUrl ?? samplePdfPath()
  /** Stable reference for <Document file={...} /> — new object each render triggers reloads (see react-pdf warning). */
  const pdfJsFile = useMemo((): string | { data: Uint8Array } => {
    if (uploadedBuffer != null) {
      return { data: new Uint8Array(uploadedBuffer.slice(0)) }
    }
    return stringDocumentSource
  }, [uploadedBuffer, stringDocumentSource])

  const nativeIframeSrc =
    previewObjectUrl ?? (uploadedFile ? null : remotePdfUrl ?? samplePdfPath())

  const pdfSourceKey =
    uploadedBuffer != null
      ? `file:${uploadedBuffer.byteLength}:${uploadedFile?.name ?? ''}`
      : uploadedFile != null
        ? `pending:${uploadedFile.name}:${uploadedFile.size}:${uploadedFile.lastModified}`
        : `url:${stringDocumentSource}`

  const useNativePreview =
    iframeFallbackKey !== null && iframeFallbackKey === pdfSourceKey

  useEffect(() => {
    const el = previewRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      setPageWidth(Math.max(240, Math.min(720, w - 8)))
    })
    ro.observe(el)
    setPageWidth(Math.max(240, Math.min(720, el.clientWidth - 8)))
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!previewObjectUrl) return
    return () => URL.revokeObjectURL(previewObjectUrl)
  }, [previewObjectUrl])

  const documentLabel = uploadedFile
    ? uploadedFile.name
    : remotePdfUrl
      ? filenameFromUrl(remotePdfUrl)
      : 'Sample document (replace with your PDF)'

  const onPdfLoad = useCallback((e: { numPages: number }) => {
    setNumPages(e.numPages)
  }, [])

  const onPdfError = useCallback(
    (err: Error) => {
      console.warn('PDF.js preview failed, using browser viewer if available:', err)
      setNumPages(0)
      setIframeFallbackKey(pdfSourceKey)
    },
    [pdfSourceKey],
  )

  const onPickFile = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const resetUpload = useCallback(() => {
    bufferLoadSeq.current += 1
    setUploadedFile(null)
    setUploadedBuffer(null)
    setPreviewObjectUrl(null)
    setIframeFallbackKey(null)
    setNumPages(0)
    setDone(false)
    setSignatureDataUrl(null)
    setSubmitError(null)
    setSignedDate('')
  }, [])

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !isPdfFile(f)) return

    bufferLoadSeq.current += 1
    const seq = bufferLoadSeq.current

    setIframeFallbackKey(null)
    setNumPages(0)
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl)
    const objectUrl = URL.createObjectURL(f)
    setPreviewObjectUrl(objectUrl)
    setUploadedFile(f)
    setUploadedBuffer(null)
    setDone(false)
    setSignatureDataUrl(null)
    setSubmitError(null)
    setSignedDate('')

    void f.arrayBuffer().then((buf) => {
      if (seq !== bufferLoadSeq.current) return
      setNumPages(0)
      setUploadedBuffer(buf)
    })
  }, [previewObjectUrl])

  const useSample = useCallback(() => {
    if (isDocumentLocked) return
    resetUpload()
  }, [isDocumentLocked, resetUpload])

  const clearSignature = useCallback(() => {
    sigRef.current?.clear()
    setSubmitError(null)
  }, [])

  const submit = useCallback(() => {
    setSubmitError(null)
    const pad = sigRef.current
    if (!signedDate.trim()) {
      setSubmitError('Please choose the date you are signing.')
      return
    }
    if (!pad || pad.isEmpty()) {
      setSubmitError('Please sign in the box before submitting.')
      return
    }
    const trimmed = pad.getTrimmedCanvas()
    const dataUrl = trimmed.toDataURL('image/png')
    setSignatureDataUrl(dataUrl)
    setDone(true)
  }, [signedDate])

  const downloadSignature = useCallback(() => {
    if (!signatureDataUrl) return
    const a = document.createElement('a')
    a.href = signatureDataUrl
    a.download = 'signature.png'
    a.click()
  }, [signatureDataUrl])

  const showPdfJs =
    !useNativePreview && !bufferLoading && (uploadedBuffer != null || !uploadedFile)

  const showIframe =
    useNativePreview &&
    !bufferLoading &&
    nativeIframeSrc != null &&
    canEmbedPdfInIframe(nativeIframeSrc)

  const showExternalPdfLink =
    useNativePreview &&
    !bufferLoading &&
    !showIframe &&
    /^https?:\/\//i.test(stringDocumentSource)

  const showBufferSpinner = bufferLoading

  return (
    <div className="mx-auto flex min-h-svh max-w-3xl flex-col px-4 py-8 md:px-10">
      <header className="mb-8 text-center">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Arul Health
        </p>
        <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
          Document review & signature
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-pretty text-sm leading-relaxed text-muted-foreground">
          Review the document below, then sign to acknowledge. Your signature is captured
          separately—it is not drawn onto the PDF preview.
        </p>
      </header>

      <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-card-foreground">Document</h2>
            <p className="text-xs text-muted-foreground">{documentLabel}</p>
            {isDocumentLocked ? (
              <p className="mt-2 text-xs text-muted-foreground">
                This document is set for this signing link. It cannot be changed.
              </p>
            ) : null}
          </div>
          {!isDocumentLocked ? (
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={onFileChange}
              />
              <button
                type="button"
                onClick={onPickFile}
                className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted/80"
              >
                Upload PDF
              </button>
              <button
                type="button"
                onClick={useSample}
                className="inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Use sample
              </button>
            </div>
          ) : null}
        </div>

        <div
          ref={previewRef}
          className="mt-6 max-h-[min(70vh,560px)] overflow-y-auto rounded-lg border border-dashed border-border bg-muted/30 p-3"
        >
          {showBufferSpinner ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Loading PDF…
            </p>
          ) : showPdfJs ? (
            <Document
              key={
                uploadedBuffer
                  ? `buf-${uploadedBuffer.byteLength}-${uploadedFile?.name ?? ''}`
                  : stringDocumentSource
              }
              file={pdfJsFile}
              options={pdfDocumentOptions}
              onLoadSuccess={onPdfLoad}
              onLoadError={onPdfError}
              loading={
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Loading PDF…
                </p>
              }
              className="flex flex-col items-center gap-4"
            >
              {Array.from({ length: numPages }, (_, i) => (
                <Page
                  key={i + 1}
                  pageNumber={i + 1}
                  width={pageWidth}
                  renderTextLayer={false}
                  renderAnnotationLayer={false}
                  className="shadow-md"
                />
              ))}
            </Document>
          ) : null}

          {showIframe && nativeIframeSrc ? (
            <iframe
              title="PDF preview"
              src={nativeIframeSrc}
              className="h-[min(65vh,520px)] w-full rounded-md border border-border bg-white"
            />
          ) : null}

          {showExternalPdfLink ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              <p className="text-destructive">
                Embedded preview is blocked for this PDF host (browser security).
              </p>
              <a
                href={stringDocumentSource}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex text-primary underline-offset-4 hover:underline"
              >
                Open PDF in new tab
              </a>
            </div>
          ) : null}

          {!showBufferSpinner &&
          !showPdfJs &&
          !showIframe &&
          !showExternalPdfLink &&
          uploadedFile ? (
            <p className="py-8 text-center text-sm text-destructive">
              Could not show a preview of this PDF in the browser. You can still sign
              below; try another browser or export the form to a simpler PDF if the
              problem persists.
            </p>
          ) : null}
        </div>

        <div className="mt-8 border-t border-border pt-8">
          <h2 className="text-sm font-semibold text-card-foreground">
            Signature & date
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Draw your signature and enter today&apos;s date (or the date you are signing).
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_minmax(0,11rem)] md:items-end">
            <div className="overflow-hidden rounded-lg border border-border bg-background">
              <SignatureCanvas
                ref={sigRef}
                canvasProps={{
                  className: 'w-full touch-none',
                  style: { height: 160 },
                }}
                backgroundColor="rgba(255,255,255,0)"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="signed-date"
                className="text-xs font-medium text-foreground"
              >
                Date signed
              </label>
              <input
                id="signed-date"
                type="date"
                value={signedDate}
                onChange={(e) => {
                  setSignedDate(e.target.value)
                  setSubmitError(null)
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </div>
          </div>

          {submitError ? (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {submitError}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={clearSignature}
              className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted/80"
            >
              Clear signature
            </button>
            <button
              type="button"
              onClick={submit}
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:opacity-90"
            >
              Submit signature
            </button>
          </div>
        </div>

        {done && signatureDataUrl ? (
          <div
            className="mt-6 rounded-lg border border-border bg-muted/50 p-4"
            role="status"
          >
            <p className="text-sm font-medium text-foreground">Signature captured</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Date signed:{' '}
              <span className="font-medium text-foreground">{signedDate}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              In a full integration you would POST this image and metadata to your server.
              Here you can download the PNG for testing.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <img
                src={signatureDataUrl}
                alt="Captured signature"
                className="max-h-20 rounded border border-border bg-white p-2"
              />
              <button
                type="button"
                onClick={downloadSignature}
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                Download PNG
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <footer className="mt-10 text-center text-xs text-muted-foreground">
        Built with care — simple PDF preview & signature capture.
      </footer>
    </div>
  )
}

export default App
