/** Messages between the extension (Node) and the webview (designer) */

export interface InitData {
  /** Content of the .tcpdf file */
  text: string
  fileName: string
  fonts: { gothic?: string; gothicBold?: string; mincho?: string; minchoBold?: string }
  workerUri: string
  /** pdf.js CMap folder (ending with "/") */
  cmapUri: string
  /** UI locale of the designer, from the VS Code display language (`vscode.env.language`) */
  locale: 'ja' | 'en'
}

export type ToWebview =
  | { type: 'init'; data: InitData }
  /** The document changed on the VS Code side (text edit, undo, etc.) */
  | { type: 'update'; text: string }
  | { type: 'result'; id: number; ok: boolean; value?: unknown; error?: string }

export type ToExtension =
  | { type: 'ready' }
  /** Content edited in the designer */
  | { type: 'edit'; text: string }
  | { type: 'saveFile'; id: number; fileName: string; data: string | number[]; binary: boolean; mime: string }
  | { type: 'openFile'; id: number; accept: string }
  | { type: 'openAsText' }
  /** System font list → { family, label }[] */
  | { type: 'listFonts'; id: number }
  /** System font file → base64 string / null */
  | { type: 'loadFont'; id: number; family: string; bold: boolean }
  /** Create the PDF with PHP (TCPDF) → { pdf: base64, renderer: string } */
  | { type: 'renderPdf'; id: number; design: unknown; data: Record<string, unknown> }
  | { type: 'error'; message: string }
