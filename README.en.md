# TCPDF Template Designer (VS Code / Cursor extension)

**English** | [日本語](./README.md)

Opening a `.tcpdf` file starts a GUI designer that edits the template directly. Previews and PDF exports are created with **PHP: [tcpdf-template](https://github.com/ChooseChoiceNet/tcpdf_template_core) (TCPDF + FPDI)**, so you see the same PDF your server will produce.

## Requirements

- **PHP 8.1 or later** (set `tcpdfTemplate.phpPath` if `php` is not in PATH)
- tcpdf-template, TCPDF and FPDI are bundled. When the workspace has `choosechoicenet/tcpdf-template` installed with composer, that copy is used instead

Run "TCPDF Template: Check PHP and TCPDF" to see which PHP / TCPDF / FPDI are used.

## Updates

The extension checks GitHub Releases once a day and offers to update itself ("TCPDF Template: Check for Updates" checks at any time; `tcpdfTemplate.autoUpdate: false` stops the daily check).

## Settings

`tcpdfTemplate.autoUpdate`, `tcpdfTemplate.phpPath`, `tcpdfTemplate.cliPath`, `tcpdfTemplate.fonts` (TrueType files; default: the bundled BIZ UDPGothic / BIZ UDPMincho).

## Development

Run `composer install` in `packages/tcpdf-template`, then `node packages/tcpdf-template-vscode/build.mjs` from the 変換 workspace, and `npm run package` in this folder to create the `.vsix`.

## License

[Apache License 2.0](./LICENSE). Bundled: TCPDF (LGPL-3.0), FPDI (MIT), BIZ UDP fonts (SIL OFL 1.1), pdf.js (Apache-2.0), React (MIT).
