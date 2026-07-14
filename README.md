# Konnyaku Preview

VS Codeの通常テキストエディタで開いている文書を、原本を書き換えずに翻訳プレビューする拡張機能です。

- Markdownは構造を保ったプレビューとして表示
- `.txt`、ログ、JSON、YAML、JavaScriptなどは汎用テキスト表示
- コード、識別子、JSONキー、コマンド、パス、URLなどを可能な限り原文のまま保護
- 原文の未保存編集にもdebounce付きで追従
- 原本ファイルは変更しない

## VSIXからインストール

1. VS Codeで拡張機能ビューを開く。
2. 拡張機能ビュー右上の `...` をクリックする。
3. **VSIX からのインストール...** を選ぶ。
4. `KonnyakuPreview-0.1.0.vsix` を選ぶ。
5. VS Codeに再読み込みを求められた場合は再読み込みする。

PowerShellやExtension Development Hostを毎回起動する必要はありません。

## 使い方

1. VS Codeの通常テキストエディタで翻訳したい文書を開く。
2. エディター右上のこんにゃくアイコンを押す。
3. 右側に開く **Konnyaku Preview** で言語とモードを選ぶ。

コマンドパレットから **Konnyaku Preview: Open** を実行しても開けます。

### 言語

初期設定は次の2言語です。

- `ja`: 日本語
- `en`: 英語

表示する言語はVS Code設定の `konnyakuPreview.targetLanguages` で変更できます。

### 翻訳モード

- `normal`: APIキーなしで使う通常モード
- `cloud`: Google Cloud Translation Basic v2を使うモード

`cloud` のAPIキーは次のコマンドでVS Code SecretStorageへ保存・削除します。

- **Konnyaku Preview: Set Google Basic API Key**
- **Konnyaku Preview: Delete Google Basic API Key**

APIキーはプレビューやログへ表示しません。

## 追従とハイライト

- 原文エディタをスクロールすると、対応する翻訳ブロックへ追従します。
- 原文エディタで文字列を選択すると、対応する翻訳ブロックを水色でハイライトします。
- Markdownでは、VS Code通常プレビューのスクロールが原文へ反映される設定の場合、原文を経由してKonnyaku Previewも追従します。

現在、VS Code通常Markdownプレビュー内で選択した文字列をKonnyaku Previewへ直接伝える公開APIがないため、その青い選択範囲はKonnyaku Previewへ連携しません。ハイライトには原文エディタ側の選択を使ってください。

## 開発構成

ランタイムはJavaScriptです。VS Codeが `src/extension.js` を直接読み込むため、利用時のTypeScriptコンパイル、bundle、`npm install` は不要です。

開発用テストは `.development` にあり、配布VSIXには含まれません。
