/**
 * Build of the VS Code / Cursor extension
 *   dist/extension.cjs        … the extension (Node; everything except vscode is bundled)
 *   dist/webview/webview.js   … the designer (React)
 *   dist/webview/webview.css
 *   dist/pdf.worker.min.mjs   … pdf.js worker for the preview
 *   dist/cmaps/               … pdf.js CMaps (to preview PDFs whose fonts are not embedded)
 *   dist/fonts/               … BIZ UDPGothic / BIZ UDPMincho (SIL OFL 1.1)
 *   dist/php/                 … tcpdf-template (PHP) with TCPDF (LGPL-3.0) and FPDI (MIT); used when the workspace has no composer copy
 *
 * The PHP part is copied from packages/tcpdf-template (run `composer install` there first).
 * TCPDF's fonts are pruned to the core fonts and the Japanese CID fonts (KozGo / KozMin).
 */
import react from '@vitejs/plugin-react'
import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const dist = join(here, 'dist')
const require = createRequire(import.meta.url)

const alias = {
  '@pdfjs-template/core': join(root, 'packages/pdfjs-template/src/index.ts'),
  '@pdfjs-template/designer': join(root, 'packages/pdfjs-template-designer/src/index.ts'),
}

rmSync(dist, { recursive: true, force: true })

// Webview (a single ES module for the browser)
await build({
  configFile: false,
  root: here,
  publicDir: false,
  logLevel: 'warn',
  plugins: [react()],
  resolve: { alias },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: join(dist, 'webview'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    lib: { entry: join(here, 'webview/main.tsx'), formats: ['es'], fileName: () => 'webview.js', cssFileName: 'webview' },
    rollupOptions: { output: { codeSplitting: false } },
  },
})

// The extension (Node, CommonJS)
await build({
  configFile: false,
  root: here,
  publicDir: false,
  logLevel: 'warn',
  resolve: { alias },
  ssr: { noExternal: true, target: 'node' },
  build: {
    outDir: dist,
    emptyOutDir: false,
    ssr: join(here, 'src/extension.ts'),
    target: 'node18',
    rollupOptions: {
      external: ['vscode'],
      output: { format: 'cjs', entryFileNames: 'extension.cjs', codeSplitting: false },
    },
  },
})

// pdf.js worker and fonts
copyFileSync(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs', { paths: [root] }), join(dist, 'pdf.worker.min.mjs'))
// CMaps for previewing fonts that are not embedded
const cmaps = join(dirname(require.resolve('pdfjs-dist/package.json', { paths: [root] })), 'cmaps')
mkdirSync(join(dist, 'cmaps'), { recursive: true })
for (const f of readdirSync(cmaps)) copyFileSync(join(cmaps, f), join(dist, 'cmaps', f))
mkdirSync(join(dist, 'fonts'), { recursive: true })
for (const f of readdirSync(join(root, 'public/fonts')).filter((f) => /\.(ttf|otf|txt)$/i.test(f))) copyFileSync(join(root, 'public/fonts', f), join(dist, 'fonts', f))

// PHP: tcpdf-template + vendor (TCPDF, FPDI)
const php = join(root, 'packages/tcpdf-template')
if (!existsSync(join(php, 'vendor/autoload.php'))) throw new Error('Run `composer install` in packages/tcpdf-template first')
const phpOut = join(dist, 'php')
const KEEP_FONT = /^(courier|helvetica|times|symbol|zapfdingbats|kozgopromedium|kozminproregular|cid0jp|uni2cid_aj16)[a-z]*\.php$/
const skip = (src) => {
  const rel = src.slice(php.length + 1).split(/[\\/]/).join('/')
  if (/^(tests|docs)(\/|$)/.test(rel) || /^vendor\/tecnickcom\/tcpdf\/(examples|tools|CHANGELOG)/.test(rel)) return false
  const m = /^vendor\/tecnickcom\/tcpdf\/fonts\/(.+)$/.exec(rel)
  if (m) return !statSync(src).isDirectory() && KEEP_FONT.test(m[1])
  return true
}
for (const f of ['composer.json', 'LICENSE', 'src', 'bin', 'vendor']) {
  if (existsSync(join(php, f))) cpSync(join(php, f), join(phpOut, f), { recursive: true, filter: (src) => src === join(php, f) || skip(src) })
}

console.log('built:', readdirSync(dist).join(', '))
