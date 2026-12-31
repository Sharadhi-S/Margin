# Margin

A Chrome extension for highlighting, drawing, and taking contextual notes while browsing.

Margin brings the feel of a digital notebook to the web.

## Features

- Color-coded text highlighting
- Notes attached to highlights
- Freehand drawing with adjustable colors and thickness
- Undo and clear drawing controls
- Screenshot snipping
- Local storage for saved annotations
- Chrome side panel notebook
- Reader-style PDF export of main page content with inline notes and pen drawings

## Installation

1. Clone this repository and open a terminal in the project folder.
2. Install Node.js, then run `npm ci` to install the project dependencies.
3. For the optional webcam air pen, run `npm run setup:air`. This downloads the hand-tracking model and copies the local runtime into the extension.
4. Open `chrome://extensions` in Chrome.
5. Enable Developer mode and click **Load unpacked**.
6. Select the `extension` folder.
7. Open a webpage and click the Margin extension icon.

After changing extension files or setting up the air pen, click **Reload** on the extension card. Refresh any source tabs that were already open.

## Built With

- JavaScript
- HTML and CSS
- Chrome Extensions Manifest V3
- Canvas API
- CSS Custom Highlight API

## Privacy

Margin stores notes, highlights, and snips in Chrome extension storage. Visual exports use local IndexedDB storage. Page URLs and captured content are saved with your work.

Screenshot capture requires temporary access to the active tab. The extension runs on HTTP and HTTPS pages to display and restore annotations. The optional air pen requests camera access when you start it, processes video locally, and does not request audio. The setup command downloads the hand model from Google once. Margin does not include a server or send your notes or camera feed to one.

## Roadmap

- Video timestamp notes
- Drawing shapes and arrows
- Optional AI-assisted notes
- Improved annotation restoration on dynamic websites

## Preview

![Margin highlighting, drawing, and screenshot tools](docs/images/margin-overview.png)

## Exporting a notebook

Open Margin from its toolbar icon on the source page. Highlight text, add notes, or draw with the pen. Choose **Export notebook** and keep the source tab active while Margin scrolls and captures it. Review the visual notebook, then choose **Save as PDF**.

The export uses actual screenshots of the page, including visible highlights and pen marks. Written notes appear in a numbered gutter beside their selected passages. Page notes and notes that cannot be placed appear after the captured pages. Margin hides common navigation, footers, ads, comments, and related-content sections during capture, then restores the page. Promotional sections such as Keep exploring and product trials are also detected by their headings. Resource sections are filtered when they contain multiple links. Full-width unwanted sections are skipped to reduce blank gaps. Sections containing saved highlights or pen marks are preserved.

For a PDF containing only saved snips from the current page, choose **Export snips only**, then **Save as PDF**. This uses the saved screenshots without capturing the page again. If there are no snips, capture an area first.

The source URL is clickable in the PDF. Captures are stored locally in the extension's IndexedDB. Dynamic pages, nested scrolling areas, protected video, and sites with unusual layouts may need manual review. Screenshots are images, so their text is not selectable in the PDF.

## Tests

Run the capture and air pen regression tests with

```powershell
npm test
```

## Webcam air pen

The optional air pen uses local MediaPipe hand tracking. Follow the [air pen lesson](docs/air-pen-handwriting.md) to install the model and improve handwriting control.

## License

[MIT](LICENSE)
