# PDF Craft for Zotero

Official Zotero plugin (Zotero 7, 8, 9, and 10) for **[PDF Craft](https://pdfcraft.ai/?utm_source=zotero_plugin&utm_medium=github&utm_campaign=zotero-pdf-craft)** — built by the creators of the open-source [pdf-craft](https://github.com/oomol-lab/pdf-craft) and [epub-translator](https://github.com/oomol-lab/epub-translator) projects.

Right-click any PDF or bibliographic item inside Zotero to translate academic papers while preserving their original layout, OCR scanned PDFs into clean EPUB or Markdown, or build bilingual EPUB editions — and automatically attach the result back to the Zotero item.

## Features

- **Translate PDF (Keep Layout)**: Translate academic PDFs across 22 languages while preserving figures, tables, equations, and multi-column structure.
- **Translate PDF to Bilingual EPUB**: Convert and translate papers or books into side-by-side / paragraph-paired bilingual EPUBs (supports bilingual, inline bilingual, or translation-only layouts).
- **OCR Scanned PDF to EPUB**: Turn image-based or scanned PDFs into reflowable EPUB with layout refinement and footnote extraction.
- **Convert PDF to Markdown (ZIP)**: Extract structured Markdown and assets from scanned or digital PDFs into a ZIP attachment.
- **Direct Zotero Attachment Integration**: Works on single or multiple selected Zotero items (or direct PDF attachments) and automatically imports the converted file under the parent item.
- **Multilingual UI**: Localized for English (`en-US`), Simplified Chinese (`zh-CN`), Japanese (`ja-JP`), and Korean (`ko-KR`).

## Supported Zotero Versions

- Zotero 7.0 through Zotero 10.x

## Installation

1. Download the latest `zotero-pdf-craft-*.xpi` from [GitHub Releases](https://github.com/oomol-lab/zotero-pdf-craft/releases/latest) (or install via the Zotero Add-on Market).
2. In Zotero, open **Tools -> Plugins** (or **Tools -> Add-ons**).
3. Click the gear icon in the top-right corner and choose **Install Plugin From File...**
4. Select the downloaded `.xpi` file.

## Configuration

1. Open **Zotero Settings -> PDF Craft** (or **Tools -> PDF Craft Settings...**).
2. Click **Get API Key on pdfcraft.ai** to create or copy your API key from [pdfcraft.ai/workspace/api-keys](https://pdfcraft.ai/workspace/api-keys?utm_source=zotero_plugin&utm_medium=plugin&utm_campaign=zotero-pdf-craft).
3. Paste your API key, choose your default target language and options, and click **Test Key**.
4. Right-click any Zotero item with a PDF attachment -> **PDF Craft** -> choose an action.

## Pricing and External Service Disclosure

- This Zotero plugin itself is 100% open source under the [MIT License](LICENSE).
- Document OCR, layout reconstruction, and translation run on the cloud API at [pdfcraft.ai](https://pdfcraft.ai/?utm_source=zotero_plugin&utm_medium=github&utm_campaign=zotero-pdf-craft).
- New accounts include free starter credits; continued usage uses pay-as-you-go credits or plans listed at [pdfcraft.ai/pricing](https://pdfcraft.ai/pricing?utm_source=zotero_plugin&utm_medium=github&utm_campaign=zotero-pdf-craft).

## Building and Testing Locally

Requires Node.js 18+ and Python 3 (zero npm dependencies required):

```bash
node scripts/build_xpi.mjs
node --test tests/*.test.mjs
```

The built package is written to `dist/zotero-pdf-craft-<version>.xpi` and `update.json` is updated with its SHA-256 hash.

## License

[MIT](LICENSE)
