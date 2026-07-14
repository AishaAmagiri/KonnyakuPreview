# Konnyaku Preview

A VS Code extension for read-only translation previews of documents opened in the normal text editor.

- Renders Markdown with its structure preserved.
- Uses a generic text view for `.txt`, logs, JSON, YAML, JavaScript, and other text documents.
- Preserves source code, identifiers, JSON keys, commands, file paths, URLs, and other protected values where possible.
- Follows unsaved source edits with a debounced live refresh.
- Never modifies the original source file.

## Install from a VSIX

1. Open the Extensions view in VS Code.
2. Select the `...` menu in the upper-right corner of the Extensions view.
3. Select **Install from VSIX...**.
4. Choose `KonnyakuPreview-1.0.0.vsix`.
5. Reload VS Code if prompted.

You do not need to launch PowerShell or an Extension Development Host each time you use the extension.

## Usage

1. Open the document you want to translate in VS Code's normal text editor.
2. Select the Konnyaku icon in the editor title bar.
3. Choose a language and mode in the **Konnyaku Preview** panel that opens to the side.

You can also run **Konnyaku Preview: Open** from the Command Palette.

### Languages

The default target languages are:

- `ja`: Japanese
- `en`: English

You can change the languages shown in the selector with the `konnyakuPreview.targetLanguages` VS Code setting.

### Translation modes

- `normal`: the default mode, which does not require an API key
- `cloud`: Google Cloud Translation Basic v2

Use the following commands to store or remove the `cloud` API key in VS Code SecretStorage:

- **Konnyaku Preview: Set Google Basic API Key**
- **Konnyaku Preview: Delete Google Basic API Key**

The API key is never displayed in the preview or logs.

## Following and highlighting

- Scrolling the source editor reveals the corresponding translated block.
- Selecting text in the source editor highlights the corresponding translated block in cyan.
- For Markdown, when VS Code is configured to synchronize built-in preview scrolling with the source editor, Konnyaku Preview follows through the source editor.

VS Code does not expose a public API for forwarding text selections from its built-in Markdown Preview to another extension. Therefore, the blue text selection in the built-in preview is not mirrored in Konnyaku Preview. Select text in the source editor when you need the corresponding-block highlight.

## Development

The runtime is plain JavaScript. VS Code loads `src/extension.js` directly, so using the extension does not require TypeScript compilation, bundling, or `npm install`.

Development-only checks live under `.development` and are excluded from the packaged VSIX.
