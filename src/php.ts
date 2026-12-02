/**
 * Creating PDFs with PHP: runs `php tcpdf-template serve` (the CLI of choosechoicenet/tcpdf-template)
 * with a JSON request on stdin and reads the PDF from stdout.
 */
import { extractFont, usedFontFamilies, type TemplateDesign } from '@pdfjs-template/core'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import * as path from 'node:path'
import * as vscode from 'vscode'
import { systemFaceOf } from './systemFonts'

/** Bundled BIZ UDP fonts (SIL OFL 1.1) */
const BUNDLED_FONTS = {
  gothic: 'BIZUDPGothic-Regular.ttf',
  gothicBold: 'BIZUDPGothic-Bold.ttf',
  mincho: 'BIZUDPMincho-Regular.ttf',
} as const

export interface FontPaths {
  gothic?: string
  gothicBold?: string
  mincho?: string
  minchoBold?: string
  custom?: Record<string, { regular?: string; bold?: string }>
}

const CANDIDATES =
  process.platform === 'win32'
    ? ['php', 'C:\\php\\php.exe', 'C:\\xampp\\php\\php.exe']
    : ['php', '/opt/homebrew/bin/php', '/usr/local/bin/php', '/usr/bin/php', '/opt/homebrew/opt/php@8.3/bin/php', '/opt/homebrew/opt/php@8.4/bin/php']

const config = () => vscode.workspace.getConfiguration('tcpdfTemplate')

function run(cmd: string, args: string[], input?: string, timeout = 120_000): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const out: Buffer[] = []
    const err: Buffer[] = []
    const timer = setTimeout(() => p.kill(), timeout)
    p.stdout.on('data', (b: Buffer) => out.push(b))
    p.stderr.on('data', (b: Buffer) => err.push(b))
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    p.on('close', (code) => {
      clearTimeout(timer)
      resolve({ stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8'), code: code ?? -1 })
    })
    p.stdin.on('error', () => undefined)
    p.stdin.end(input ?? '')
  })
}

let phpCache: { key: string; php: Promise<string> } | null = null

/** The PHP executable (the setting, then PATH and the usual folders). Throws when none works */
export function findPhp(): Promise<string> {
  const setting = (config().get<string>('phpPath') || 'php').trim()
  if (phpCache?.key === setting) return phpCache.php
  const php = (async () => {
    const list = [setting, ...CANDIDATES.filter((c) => c !== setting)]
    const errors: string[] = []
    for (const c of list) {
      try {
        const { stdout, code } = await run(c, ['-r', 'echo PHP_VERSION_ID;'], undefined, 10_000)
        const id = Number(stdout.toString())
        if (code === 0 && id >= 80100) return c
        if (code === 0) errors.push(`${c}: PHP ${id}`)
      } catch {
        // not found → try the next one
      }
    }
    throw new Error(
      vscode.l10n.t('PHP 8.1 or later was not found. Set "tcpdfTemplate.phpPath" in the settings.') + (errors.length ? ` (${errors.join(', ')})` : ''),
    )
  })()
  phpCache = { key: setting, php }
  php.catch(() => (phpCache = null))
  return php
}

/** The tcpdf-template CLI: the setting → the workspace's composer package → the bundled copy */
export function findCli(ctx: vscode.ExtensionContext, near?: vscode.Uri): { path: string; source: 'setting' | 'workspace' | 'bundled' } {
  const setting = (config().get<string>('cliPath') || '').trim()
  if (setting) return { path: setting, source: 'setting' }
  const rel = path.join('vendor', 'choosechoicenet', 'tcpdf-template', 'bin', 'tcpdf-template')
  const dirs: string[] = []
  if (near?.scheme === 'file') {
    // Folders from the template up to its workspace folder
    const ws = vscode.workspace.getWorkspaceFolder(near)?.uri.fsPath
    let d = path.dirname(near.fsPath)
    for (let i = 0; i < 12; i++) {
      dirs.push(d)
      if (d === ws || path.dirname(d) === d) break
      d = path.dirname(d)
    }
  }
  for (const f of vscode.workspace.workspaceFolders ?? []) dirs.push(f.uri.fsPath)
  for (const d of dirs) {
    const p = path.join(d, rel)
    if (existsSync(p)) return { path: p, source: 'workspace' }
  }
  return { path: vscode.Uri.joinPath(ctx.extensionUri, 'dist', 'php', 'bin', 'tcpdf-template').fsPath, source: 'bundled' }
}

/** Fonts from the setting (relative to the first workspace folder), or the bundled BIZ UDP fonts */
function configuredFonts(ctx: vscode.ExtensionContext): FontPaths {
  const set = config().get<FontPaths>('fonts') ?? {}
  const base = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? ''
  const abs = (p: string | undefined) => (p ? (path.isAbsolute(p) ? p : path.join(base, p)) : undefined)
  const out: FontPaths = {}
  if (set.gothic || set.mincho) {
    for (const k of ['gothic', 'gothicBold', 'mincho', 'minchoBold'] as const) out[k] = abs(set[k])
  } else {
    for (const [k, f] of Object.entries(BUNDLED_FONTS)) out[k as keyof typeof BUNDLED_FONTS] = vscode.Uri.joinPath(ctx.extensionUri, 'dist', 'fonts', f).fsPath
  }
  out.custom = {}
  for (const [family, faces] of Object.entries(set.custom ?? {})) out.custom[family] = { regular: abs(faces.regular), bold: abs(faces.bold) }
  return out
}

/** Font file of a system font for PHP (a face of a TTC is extracted to the cache, since TCPDF cannot read TTC files) */
async function systemFontPath(ctx: vscode.ExtensionContext, family: string, bold: boolean): Promise<string | undefined> {
  const face = await systemFaceOf(family, bold)
  if (!face) return undefined
  // TCPDF converts TrueType (glyf) outlines only; CFF fonts are checked again on the PHP side and fall back to a named font
  if (!/\.ttc$/i.test(face.file)) return face.file
  const dir = vscode.Uri.joinPath(ctx.globalStorageUri, 'ttc').fsPath
  const out = path.join(dir, createHash('md5').update(`${face.file}#${face.index}`).digest('hex') + '.ttf')
  if (!existsSync(out)) {
    await fs.mkdir(dir, { recursive: true })
    const bytes = await extractFont(new Uint8Array(await fs.readFile(face.file)), face.index)
    await fs.writeFile(out, bytes)
  }
  return out
}

/** Fonts for a template: the configured / bundled ones, plus system fonts used by the template */
async function fontsFor(ctx: vscode.ExtensionContext, design: TemplateDesign): Promise<FontPaths> {
  const fonts = configuredFonts(ctx)
  for (const family of usedFontFamilies(design)) {
    if (family === 'gothic' || family === 'mincho' || fonts.custom?.[family]) continue
    const [regular, bold] = await Promise.all([
      systemFontPath(ctx, family, false).catch(() => undefined),
      systemFontPath(ctx, family, true).catch(() => undefined),
    ])
    if (regular || bold) fonts.custom![family] = { regular, bold }
  }
  return fonts
}

/** Builtin fonts shown on the designer's canvas (the same files as the PDF uses) */
export function displayFonts(ctx: vscode.ExtensionContext): FontPaths {
  return configuredFonts(ctx)
}

/** Create a PDF with PHP. `doc` = the template file (its folder is where a background PDF given by file name is read) */
export async function renderWithPhp(
  ctx: vscode.ExtensionContext,
  design: TemplateDesign,
  data: Record<string, unknown>,
  doc?: vscode.Uri,
): Promise<Uint8Array> {
  const php = await findPhp()
  const cli = findCli(ctx, doc)
  const request = {
    design,
    data,
    options: {
      fonts: await fontsFor(ctx, design),
      fontCacheDir: vscode.Uri.joinPath(ctx.globalStorageUri, 'tcpdf-fonts').fsPath,
    },
    basePath: doc?.scheme === 'file' ? path.dirname(doc.fsPath) : undefined,
  }
  await fs.mkdir(ctx.globalStorageUri.fsPath, { recursive: true })
  const { stdout, stderr, code } = await run(php, [cli.path, 'serve'], JSON.stringify(request))
  if (code !== 0 || stdout.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error((stderr || stdout.toString('utf8')).trim().slice(0, 2000) || `php exited with ${code}`)
  }
  return new Uint8Array(stdout.buffer, stdout.byteOffset, stdout.length)
}

/** Versions of PHP / TCPDF / FPDI as reported by the CLI */
export async function phpInfo(ctx: vscode.ExtensionContext, near?: vscode.Uri): Promise<{ php: string; cli: ReturnType<typeof findCli>; info: Record<string, string> }> {
  const php = await findPhp()
  const cli = findCli(ctx, near)
  const info = await new Promise<string>((resolve, reject) =>
    execFile(php, [cli.path, 'info'], { timeout: 20_000 }, (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message)) : resolve(stdout))),
  )
  return { php, cli, info: JSON.parse(info) }
}
