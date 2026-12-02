import { parseDesign, stringifyDesign, type BuiltinFontKey, type FontSet, type TemplateDesign } from '@pdfjs-template/core'
import { PdfTemplateDesigner, type DesignerHost } from '@pdfjs-template/designer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { InitData, ToExtension, ToWebview } from '../src/protocol'
import './vscode.css'

/** The few texts of this wrapper (the designer has its own catalog); the locale comes from <html lang> set by the extension */
const MESSAGES = {
  ja: { failed: '失敗しました', loading: '読み込み中…', cannotLoad: 'このファイルをテンプレートとして読み込めません。', openAsText: 'JSON（テキスト）で開く' },
  en: { failed: 'Failed', loading: 'Loading…', cannotLoad: 'This file cannot be loaded as a template.', openAsText: 'Open as JSON (text)' },
}
const M = MESSAGES[document.documentElement.lang === 'ja' ? 'ja' : 'en']

interface VsCodeApi {
  postMessage(m: ToExtension): void
}
declare function acquireVsCodeApi(): VsCodeApi
const vscode = acquireVsCodeApi()

/* ---------- Communication with the extension ---------- */

let seq = 0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()

function request<T>(build: (id: number) => ToExtension): Promise<T> {
  const id = ++seq
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    vscode.postMessage(build(id))
  })
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/** The pdf.js worker cannot be started directly from the webview's cross-origin URL, so it is loaded as a Blob */
async function workerBlobUrl(uri: string): Promise<string | undefined> {
  try {
    const code = await (await fetch(uri)).text()
    return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  } catch {
    return undefined
  }
}

function createVsCodeHost(init: InitData, workerSrc: string | undefined): DesignerHost {
  let fonts: Promise<FontSet> | null = null
  return {
    loadFonts() {
      fonts ??= (async () => {
        const out: FontSet = {}
        await Promise.all(
          Object.entries(init.fonts).map(async ([k, url]) => {
            if (!url) return
            const res = await fetch(url)
            if (res.ok) out[k as BuiltinFontKey] = await res.arrayBuffer()
          }),
        )
        return out
      })()
      return fonts
    },
    async saveFile(fileName, data, mime) {
      const binary = typeof data !== 'string'
      await request((id) => ({
        type: 'saveFile',
        id,
        fileName,
        mime,
        binary,
        data: binary ? bytesToBase64(data as Uint8Array) : (data as string),
      }))
    },
    openFile(accept) {
      return request((id) => ({ type: 'openFile', id, accept }))
    },
    // Previews and downloads are created by PHP (TCPDF + FPDI) on the extension side
    rendererName: 'TCPDF',
    async renderPdf(design, data) {
      const b64 = await request<string>((id) => ({ type: 'renderPdf', id, design, data }))
      return base64ToBytes(b64)
    },
    pdfWorkerSrc: workerSrc,
    pdfCMapUrl: init.cmapUri,
    // System fonts are looked up by the extension (Node) in the font folders
    systemFontsAuto: true,
    listSystemFonts() {
      return request((id) => ({ type: 'listFonts', id }))
    },
    async loadSystemFont(family, bold) {
      const b64 = await request<string | null>((id) => ({ type: 'loadFont', id, family, bold }))
      return b64 ? base64ToBytes(b64) : null
    },
  }
}

/* ---------- UI ---------- */

function App() {
  const [init, setInit] = useState<InitData | null>(null)
  const [workerSrc, setWorkerSrc] = useState<string | undefined>()
  const [doc, setDoc] = useState<{ design: TemplateDesign | null; error?: string; key: number }>({ design: null, key: 0 })
  /** Same content as the document (to avoid echoing our own edits back, and to not mark the file dirty just by opening it) */
  const synced = useRef<string>('')
  const timer = useRef<number>(0)
  const skipFirst = useRef(true)

  useEffect(() => {
    const load = (text: string) => {
      synced.current = text
      skipFirst.current = true
      try {
        const design = parseDesign(text)
        setDoc((d) => ({ design, key: d.key + 1 }))
      } catch (e) {
        setDoc((d) => ({ design: null, error: e instanceof Error ? e.message : String(e), key: d.key + 1 }))
      }
    }
    const onMessage = (ev: MessageEvent<ToWebview>) => {
      const m = ev.data
      if (m.type === 'init') {
        setInit(m.data)
        void workerBlobUrl(m.data.workerUri).then(setWorkerSrc)
        load(m.data.text)
      } else if (m.type === 'update') {
        // Changes made on the VS Code side (text edits, undo, etc.)
        if (m.text !== synced.current) load(m.text)
      } else if (m.type === 'result') {
        const p = pending.get(m.id)
        if (!p) return
        pending.delete(m.id)
        if (m.ok) p.resolve(m.value)
        else p.reject(new Error(m.error ?? M.failed))
      }
    }
    window.addEventListener('message', onMessage)
    vscode.postMessage({ type: 'ready' })
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const host = useMemo(() => (init ? createVsCodeHost(init, workerSrc) : null), [init, workerSrc])

  if (!init || !host) return <div className="vs-loading">{M.loading}</div>
  if (!doc.design)
    return (
      <div className="vs-error">
        <p>{M.cannotLoad}</p>
        <pre>{doc.error}</pre>
        <button type="button" onClick={() => vscode.postMessage({ type: 'openAsText' })}>
          {M.openAsText}
        </button>
      </div>
    )

  return (
    <PdfTemplateDesigner
      key={doc.key}
      host={host}
      initialDesign={doc.design}
      locale={init.locale}
      fileExtension=".tcpdf"
      className="is-vscode"
      onChange={(d) => {
        const text = stringifyDesign(d)
        if (skipFirst.current) {
          // Normalization right after opening does not modify the document
          skipFirst.current = false
          return
        }
        if (text === synced.current) return
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => {
          synced.current = text
          vscode.postMessage({ type: 'edit', text })
        }, 250)
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(<App />)
