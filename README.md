# PDF Redactor

[![Download latest release](https://img.shields.io/badge/Download-latest%20release-cf3d25?style=for-the-badge)](https://github.com/migppdev/pdf-redactor/releases/latest)
[![Latest version](https://img.shields.io/github/v/release/migppdev/pdf-redactor?style=for-the-badge&label=Version)](https://github.com/migppdev/pdf-redactor/releases)

Redact PDFs in your browser. The app creates a new, image-only PDF with opaque black rectangles baked into each page. The original stays unchanged.

| Light mode | Dark mode |
| --- | --- |
| ![Open a local PDF or try the sample](docs/images/light.png) | ![Invoice with three details marked for redaction](docs/images/dark.png) |

## Start

Download the **pdf-redactor-vX.Y.Z.zip** asset from the [latest release](https://github.com/migppdev/pdf-redactor/releases/latest). Extract the entire ZIP and open `index.html` in a recent browser. Keep the scripts, styles, `assets/` and `utils/` together. There is no build step, sign-in or remote service. **Try a sample PDF** generates a fictional invoice on your device.

If your browser restricts local scripts, serve the folder on your own machine and open [127.0.0.1:8000](http://127.0.0.1:8000).

```sh
python -m http.server 8000 --bind 127.0.0.1
```

## Edit and review

1. Choose a PDF or drop one onto the page. The sun and moon buttons change the interface. Light is the default. Neither mode changes document colors.
2. With **Redact** selected, drag a box over each sensitive detail. Leave a margin around the edges. Click or tap a box to remove it.
3. Switch to **Pan** to drag or scroll on a touchscreen. Use the page number to jump to a page. Zoom from 50% to 300% and click the percentage to reset.
4. Use **Undo** (Ctrl/Cmd+Z) and **Redo** (Ctrl/Cmd+Shift+Z) for up to 50 edits. The trash menu clears the current page or the whole document.
5. Choose **Preview** to check each page with the marks rendered into its image. Use **Back to editing** or Escape to make corrections.
6. **Download PDF** saves a copy named `redacted.pdf` once at least one mark exists. Check the downloaded copy before sharing. Close the document with the × button to release the original and edit history.

## Privacy and limitations

- The app reads the selected file locally. It bundles its scripts, font and image decoders. The content security policy blocks fetch and XHR. Only the theme choice is saved to local storage, when available. Reloading loses the document and edits.
- All pages are rendered into new images, including pages without marks. Searchable text, interactive forms, links, digital signatures, attachments and original metadata are not copied. The new PDF can contain generated metadata such as its creation time.
- The app has no automatic detection. Visible details outside the boxes can still be read or recovered with OCR. Review the entire output, including scans and annotations.
- Passwords are not supported. Each canvas is limited to 16,384 pixels per side and 16,777,216 pixels total at 2.5 pixels per PDF point. The viewer keeps nearby canvases in memory. Very large documents may still exhaust memory during export.

## Browser tests

With Python 3.10+ and the browser dependencies installed, run the following commands. The tests use generated files. Chromium uses a loopback server and WebKit opens the local HTML file directly.

```sh
python -m pip install playwright pymupdf
python -m playwright install chromium webkit
python tests/redaction.py
python tests/redaction.py --webkit-file
```

## Maintenance

The editor uses vanilla JavaScript and CSS. The bundled dependencies are [PDF.js](https://mozilla.github.io/pdf.js/) 6.5.438, [jsPDF](https://github.com/parallax/jsPDF) 4.2.1 (`dist/jspdf.umd.min.js`) and [Inter](https://rsms.me/inter/) from `@fontsource-variable/inter@5.3.2` (Latin variable weight). License notices are included in `utils/`, in the jsPDF bundle and in `assets/OFL.txt`.

PDF.js is bundled as classic scripts so it also works on local file URLs. The app uses a worker on HTTP(S) and PDF.js's main-thread fallback on local files. The JavaScript JPEG 2000 and JBIG2 decoders are bundled for offline use. To rebuild the PDF.js files from the repository root with Node.js and npm:

```sh
vendor=$(mktemp -d)
npm install --prefix "$vendor" --no-save --ignore-scripts esbuild@0.28.2 pdfjs-dist@6.5.438
PATH="$vendor/node_modules/.bin:$PATH" node tools/vendor-pdfjs.mjs "$vendor/node_modules/pdfjs-dist"
```

## Releases

After testing the commit on `main`, push a new stable tag in the form `vMAJOR.MINOR.PATCH`. The [release workflow](.github/workflows/release.yml) packages the tagged files and publishes the offline ZIP and `SHA256SUMS.txt`. Add release notes in `docs/releases/vX.Y.Z.md` before tagging, or GitHub will generate them.

To check the package locally on Linux, run `tools/package.sh v1.0.0` with the intended version. It reads committed files from `HEAD` and writes the two files to `dist/`. Verify the downloaded ZIP by saving both files together and running `sha256sum -c SHA256SUMS.txt` in their directory.

## License

[MIT](LICENSE)
