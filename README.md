# KonnyakuPreview

KonnyakuPreview is a VS Code Markdown extension for a read-only translated
reading view. It never writes to the source Markdown document.

## Workflow

Run **Konnyaku Preview: Open** from a Markdown editor or use the editor-title
action. A separate Konnyaku Preview webview opens beside the source while VS
Code's built-in Markdown Preview remains untouched.

The webview follows the active saved Markdown source. Source scrolling reveals
the corresponding translated block, and a source selection highlights the
matching block. Translation is command-triggered and refreshes when the active
source changes or the current source is saved; it does not translate every
keystroke.

Compact controls in the preview select:

- target language: `ja` (default), `en`, `ko`, `zh-CN`, or `zh-TW`
- mode: `normal` (default, no API key) or `cloud`

`normal` uses a Google Translate-compatible public endpoint. `cloud` uses
Google Cloud Translation Basic v2 and reads its API key only from VS Code
SecretStorage. Use **Konnyaku Preview: Set Google Basic API Key** and
**Konnyaku Preview: Delete Google Basic API Key** to manage it. Secret values
are not shown in the preview or logs.

## Source layout

The extension is plain JavaScript. VS Code loads `src/extension.js` directly;
there is no TypeScript compiler, generated runtime folder, dependency install,
or bundling step.

Task 031 automated checks cover batching, protected-value restoration,
stale-result rejection, source-range mapping, and runtime JavaScript syntax.
Manual VS Code workflow verification is intentionally a separate step.
