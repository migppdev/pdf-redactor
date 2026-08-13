# PDF Redactor

A simple, client-side web application for permanently redacting text and sensitive information from PDF documents directly in your browser.

## Features

- **100% Client-Side Privacy**: All processing is performed locally in the browser. No files or data are uploaded to external servers.
- **True Redaction**: Renders each PDF page as an image with black redaction boxes embedded into the canvas, ensuring that hidden text cannot be selected, copied, or recovered.
- **Interactive Marking**: Click and drag to create black redaction boxes over sensitive areas; click existing boxes to remove them.
- **Multi-page Support**: View and redact multiple pages within the same document.
- **Export to PDF**: Downloads the final redacted document in standard PDF format.

## Demo / Usage

1. Open `index.html` in any modern web browser.
2. Drag and drop your PDF file onto the drop zone, or click to select a file.
3. Click and drag over the areas on any page you wish to censor.
4. Click **Download redacted PDF** to save the processed file.

## Technical Details

Built using vanilla JavaScript and HTML5 Canvas with the following open-source libraries:
- [PDF.js](https://mozilla.github.io/pdf.js/) for rendering PDF pages to canvas.
- [jsPDF](https://github.com/parallax/jsPDF) for reconstructing and exporting the final PDF.

## Project Structure

```text
.
├── index.html          # Main HTML, CSS layout, and application logic
├── README.md           # Project documentation
└── utils/
    ├── pdf.min.js        # PDF.js core library
    ├── pdf.worker.min.js # PDF.js web worker script
    └── jspdf.umd.min.js  # jsPDF library for exporting PDFs
```

## License

MIT
