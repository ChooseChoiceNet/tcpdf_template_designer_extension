# TCPDF Template Designer（VS Code / Cursor 拡張）

[English](./README.en.md) | **日本語**

`.tcpdf` ファイルを開くと GUI デザイナーが起動し、テンプレートを直接編集できる VS Code / Cursor 拡張です。プレビューと PDF 出力は **PHP の [tcpdf-template](https://github.com/ChooseChoiceNet/tcpdf_template_core)（TCPDF + FPDI）** で作るので、サーバーで出力する PDF と同じものを確認できます。

- デザイナーの画面は [@pdfjs-template/designer](https://github.com/ChooseChoiceNet/pdfjs_template_designer) と共通（パーツの配置・表・変数・ダミーデータ・背景 PDF）
- テンプレートはテキスト（JSON）のまま保存されるので、Git の差分・元に戻す・テキストでの編集がそのまま使える
- エクスプローラーの右クリックやエディターのボタンから「PDF を出力（TCPDF）」

JavaScript（pdf-lib）で PDF を作る版は [PDF Template Designer 拡張（.pdfjs）](https://github.com/ChooseChoiceNet/pdfjs_template_designer_extension) です。両方を入れても拡張子で使い分けられます。

## 必要なもの

- **PHP 8.1 以降**（`php` が PATH に無ければ設定 `tcpdfTemplate.phpPath` に指定）
- tcpdf-template 本体・TCPDF・FPDI は拡張に同梱しています。ワークスペースに composer で `choosechoicenet/tcpdf-template` が入っていれば、**そちらを優先**して使います（サーバーと同じ版で確認できる）

コマンド「TCPDF Template: PHP と TCPDF を確認」で、使われる PHP・TCPDF・FPDI の版と場所を表示します。

## インストール

[Releases](https://github.com/ChooseChoiceNet/tcpdf_template_designer_extension/releases) の `.vsix` を入れます。

```bash
code --install-extension tcpdf-template-designer-0.1.4.vsix     # Cursor は cursor --install-extension
```

### 更新

2 回目からは、拡張が自分で更新します。

- 1 日に 1 回、起動したときに GitHub の Releases に新しいバージョンがないかを確かめます
- 新しいバージョンがあれば通知が出ます。「更新する」を押すと `.vsix` をダウンロードして入れ直します
- 入れ直したあと、ウィンドウを再読み込みすると新しいバージョンになります
- コマンドパレットの「TCPDF Template: 更新を確認」で、いつでも確かめられます
- 自動で確かめないようにするには、設定 `tcpdfTemplate.autoUpdate` を `false` にします

## 設定

| 設定 | 説明 |
| --- | --- |
| `tcpdfTemplate.autoUpdate` | 1 日に 1 回、GitHub の Releases で新しいバージョンを確かめる（既定 `true`） |
| `tcpdfTemplate.phpPath` | PHP の実行ファイル（既定 `php`。見つからなければ Homebrew などの一般的な場所も探す） |
| `tcpdfTemplate.cliPath` | `tcpdf-template` CLI のパス（空 = ワークスペースの vendor → 同梱の順） |
| `tcpdfTemplate.fonts` | PDF に使うフォント（`{"gothic": "fonts/a.ttf", "gothicBold": …, "mincho": …, "custom": {"名前": {"regular": …}}}`、最初のワークスペースフォルダーからの相対パス）。空 = 同梱の BIZ UDPゴシック / BIZ UDP明朝 |

- デザイナーでシステムフォントを選ぶと、そのフォントファイルを PHP に渡して埋め込みます（TrueType のみ。`.ttc` は 1 書体を取り出して渡します。CFF の OpenType は名前だけの指定になります）
- 背景 PDF をファイル名だけで指定したテンプレートは、テンプレートと同じフォルダーから読みます

## 開発

親のワークスペース（`変換`）で、先に `packages/tcpdf-template` で `composer install` を実行してから:

```bash
node packages/tcpdf-template-vscode/build.mjs                   # dist/ を作る（PHP 一式も dist/php に入る）
cd packages/tcpdf-template-vscode && npm run package           # dist-vsix/ に .vsix を作る
```

### リリース前の確認（自動更新のテスト）

`.vsix` を作ったら、GitHub に公開する前に必ず次を実行します。
公開した版の更新処理が壊れていると、その版の利用者は自動では上がれなくなるためです。

```bash
npm run update-test -- packages/tcpdf-template-vscode
```

- インストールされている Cursor と VS Code を、専用の一時フォルダで起動します（普段の設定や拡張には触れません）
- `dist-vsix/` のいちばん新しい `.vsix` を、更新処理（`src/selfUpdate.ts` の `installVsix`）で入れられるかを確かめます
- 最後に「✔ どのエディタでも更新できます」と出れば公開して構いません。「✖」なら公開しないでください
- Claude Code などのサンドボックスの中ではエディタを起動できません。サンドボックスの外で実行してください

公開するときは、次の 2 つも守ります（今まで出した版の更新処理が、これを前提にしています）。

- タグは `v<version>`、ファイル名は `tcpdf-template-designer-<version>.vsix`
- `.vsix` は GitHub の Releases にファイルとして上げる（GitHub が SHA-256 を付け、更新処理がそれと照らし合わせます）

## ライセンス

[Apache License 2.0](./LICENSE)。同梱物: TCPDF（LGPL-3.0）、FPDI（MIT）、BIZ UDP フォント（SIL OFL 1.1）、pdf.js（Apache-2.0）、React（MIT）など。
