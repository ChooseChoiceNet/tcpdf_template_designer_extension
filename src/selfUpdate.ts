/**
 * Updates from GitHub Releases: the extension is installed from a .vsix (it is not on a marketplace), so
 * VS Code / Cursor cannot update it. It checks the latest release itself (once a day at startup, or with
 * the "Check for Updates" command), and on the user's word downloads the .vsix and installs it.
 */
import { createHash } from 'node:crypto'
import * as vscode from 'vscode'

export interface SelfUpdateOptions {
  /** GitHub repository ("owner/name") whose releases carry the .vsix */
  repo: string
  /** Settings section ("pdfjsTemplate" → pdfjsTemplate.autoUpdate) */
  section: string
  /** Command that checks now */
  command: string
}

interface Release {
  tag_name: string
  html_url: string
  draft: boolean
  prerelease: boolean
  /** digest = "sha256:<hex>", computed by GitHub when the file was uploaded */
  assets: { name: string; browser_download_url: string; digest?: string | null }[]
}

const DAY = 24 * 60 * 60 * 1000
const LAST_CHECK = 'selfUpdate.lastCheck'
const SKIPPED = 'selfUpdate.skippedVersion'

export function registerSelfUpdate(ctx: vscode.ExtensionContext, o: SelfUpdateOptions) {
  ctx.subscriptions.push(vscode.commands.registerCommand(o.command, () => checkForUpdates(ctx, o, true)))
  if (!vscode.workspace.getConfiguration(o.section).get<boolean>('autoUpdate', true)) return
  if (Date.now() - ctx.globalState.get<number>(LAST_CHECK, 0) < DAY) return
  // Leave the startup alone
  const timer = setTimeout(() => void checkForUpdates(ctx, o, false), 15_000)
  ctx.subscriptions.push({ dispose: () => clearTimeout(timer) })
}

/** Numbers of a version ("v0.1.2" → [0, 1, 2]) */
const parts = (v: string) => v.replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0)

export function isNewer(latest: string, current: string): boolean {
  const a = parts(latest)
  const b = parts(current)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return false
}

async function checkForUpdates(ctx: vscode.ExtensionContext, o: SelfUpdateOptions, manual: boolean) {
  const pkg = ctx.extension.packageJSON as { name: string; version: string; displayName?: string }
  const title = pkg.displayName ?? pkg.name
  let release: Release
  try {
    const res = await fetch(`https://api.github.com/repos/${o.repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': `${pkg.name}-update-check` },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    release = (await res.json()) as Release
  } catch (e) {
    if (manual) void vscode.window.showErrorMessage(vscode.l10n.t('Could not check for updates: {0}', e instanceof Error ? e.message : String(e)))
    return
  }
  await ctx.globalState.update(LAST_CHECK, Date.now())

  const latest = release.tag_name.replace(/^v/i, '')
  const vsix = release.assets.find((a) => a.name === `${pkg.name}-${latest}.vsix`)
  if (release.draft || release.prerelease || !vsix || !isNewer(latest, pkg.version)) {
    if (manual) void vscode.window.showInformationMessage(vscode.l10n.t('{0} {1} is the latest version', title, pkg.version))
    return
  }
  if (!manual && ctx.globalState.get<string>(SKIPPED) === latest) return

  const update = vscode.l10n.t('Update')
  const notes = vscode.l10n.t('Release Notes')
  const skip = vscode.l10n.t('Skip This Version')
  const choice = await vscode.window.showInformationMessage(
    vscode.l10n.t('{0} {1} is available (installed: {2})', title, latest, pkg.version),
    update,
    notes,
    ...(manual ? [] : [skip]),
  )
  if (choice === notes) return void vscode.env.openExternal(vscode.Uri.parse(release.html_url))
  if (choice === skip) return void ctx.globalState.update(SKIPPED, latest)
  if (choice !== update) return

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Updating {0} to {1}…', title, latest) },
      async () => {
        const res = await fetch(vsix.browser_download_url, { headers: { 'User-Agent': `${pkg.name}-update-check` } })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (vsix.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`) {
          throw new Error(vscode.l10n.t('The downloaded file does not match the checksum of the release'))
        }
        const dir = ctx.globalStorageUri
        await vscode.workspace.fs.createDirectory(dir)
        const file = vscode.Uri.joinPath(dir, vsix.name)
        await vscode.workspace.fs.writeFile(file, bytes)
        try {
          await vscode.commands.executeCommand('workbench.extensions.installExtension', file)
        } finally {
          void vscode.workspace.fs.delete(file).then(undefined, () => undefined)
        }
      },
    )
  } catch (e) {
    const open = vscode.l10n.t('Open Releases')
    const ans = await vscode.window.showErrorMessage(vscode.l10n.t('Could not update: {0}', e instanceof Error ? e.message : String(e)), open)
    if (ans === open) void vscode.env.openExternal(vscode.Uri.parse(release.html_url))
    return
  }
  const reload = vscode.l10n.t('Reload Window')
  const ans = await vscode.window.showInformationMessage(vscode.l10n.t('Updated {0} to {1}. Reload the window to use it.', title, latest), reload)
  if (ans === reload) void vscode.commands.executeCommand('workbench.action.reloadWindow')
}
