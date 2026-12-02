/**
 * System fonts (extension side = Node).
 * Scans the font folders and reads only the name table of each file to build the family list.
 */
import { extractFont, pickFace, readFontFaces, type FontFace } from '@pdfjs-template/core'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export interface SystemFace extends FontFace {
  file: string
}

function fontDirs(): string[] {
  const home = os.homedir()
  switch (process.platform) {
    case 'darwin':
      return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library/Fonts'), '/System/Library/AssetsV2']
    case 'win32': {
      const win = process.env.WINDIR ?? 'C:\\Windows'
      const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')
      return [path.join(win, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')]
    }
    default:
      return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local/share/fonts')]
  }
}

async function walk(dir: string, depth: number, out: string[]) {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (depth > 0) await walk(p, depth - 1, out)
    } else if (/\.(ttf|otf|ttc)$/i.test(e.name)) out.push(p)
  }
}

async function facesOf(file: string): Promise<SystemFace[]> {
  const h = await fs.open(file, 'r')
  try {
    const faces = await readFontFaces(async (offset, length) => {
      const buf = Buffer.alloc(length)
      const { bytesRead } = await h.read(buf, 0, length, offset)
      return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead)
    })
    return faces.map((f) => ({ ...f, file }))
  } catch {
    return []
  } finally {
    await h.close()
  }
}

let scan: Promise<Map<string, SystemFace[]>> | null = null

/** Family name → faces */
export function systemFaces(): Promise<Map<string, SystemFace[]>> {
  scan ??= (async () => {
    const files: string[] = []
    for (const d of fontDirs()) await walk(d, 6, files)
    const map = new Map<string, SystemFace[]>()
    // Read in small parallel batches
    for (let i = 0; i < files.length; i += 16) {
      const chunk = await Promise.all(files.slice(i, i + 16).map(facesOf))
      for (const f of chunk.flat()) {
        if (f.family.startsWith('.')) continue // macOS internal fonts
        const list = map.get(f.family) ?? []
        if (!list.some((x) => x.postscriptName === f.postscriptName)) list.push(f)
        map.set(f.family, list)
      }
    }
    return map
  })()
  return scan
}

export async function listSystemFonts(): Promise<{ family: string; label?: string }[]> {
  const map = await systemFaces()
  return [...map.entries()]
    .map(([family, faces]) => ({ family, label: faces.find((f) => f.localFamily)?.localFamily }))
    .sort((a, b) => (a.label ?? a.family).localeCompare(b.label ?? b.family, 'ja'))
}

/** Font file (for a TTC, one face is extracted). null when there is no bold face */
export async function loadSystemFont(family: string, bold: boolean): Promise<Uint8Array | null> {
  const faces = (await systemFaces()).get(family)
  const face = faces && pickFace(faces, bold)
  if (!face) return null
  const bytes = new Uint8Array(await fs.readFile(face.file))
  return extractFont(bytes, face.index)
}

/** The face used for a family and weight (file and index in a TTC) */
export async function systemFaceOf(family: string, bold: boolean): Promise<SystemFace | null> {
  const faces = (await systemFaces()).get(family)
  return (faces && pickFace(faces, bold)) || null
}
