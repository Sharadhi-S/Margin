const printButton = document.getElementById("print");
const statusEl = document.getElementById("status");
const captureId = new URLSearchParams(location.search).get("capture");
const imageUrls = [];

async function loadCapture() {
    if (!captureId) throw new Error("Export a new visual notebook from the source page.");
    const capture = await MarginCaptureStore.get(captureId);
    if (!capture?.pages?.length) throw new Error("This capture could not be found.");
    const source = document.getElementById("source");
    const url = new URL(capture.url);
    if (!["https:", "http:"].includes(url.protocol)) throw new Error("Unsupported source.");
    source.href = url.href;
    source.textContent = url.href;
    const snipsOnly = capture.kind === "snips";
    document.title = capture.title + " — Margin";
    if (snipsOnly) document.querySelector("h1").textContent = "Margin snips";
    const pages = document.getElementById("pages");
    for (const [index, blob] of capture.pages.entries()) {
        const page = document.createElement("figure");
        page.className = snipsOnly ? "capture-page snip-page" : "capture-page";
        const image = document.createElement("img");
        const imageUrl = URL.createObjectURL(blob);
        imageUrls.push(imageUrl);
        image.src = imageUrl;
        image.alt = snipsOnly ? "Saved snip " + (index + 1) : "Captured webpage, page " + (index + 1);
        page.appendChild(image);
        pages.appendChild(page);
    }
    if (capture.pageNote?.trim()) {
        document.getElementById("page-note").textContent = capture.pageNote;
        document.getElementById("page-notes").hidden = false;
    }
    if (capture.extraNotes?.length) {
        const list = document.getElementById("extra-list");
        for (const item of capture.extraNotes) {
            const note = document.createElement("p");
            note.textContent = (item.text ? item.text + " — " : "") + (item.note || "");
            list.appendChild(note);
        }
        document.getElementById("extra-notes").hidden = false;
    }
    await Promise.all(Array.from(pages.querySelectorAll("img"), image => image.decode()));
    statusEl.textContent = capture.pages.length + (snipsOnly ? " snip(s)." : " captured page(s).") + " Review before printing.";
    printButton.disabled = false;
}

printButton.addEventListener("click", () => window.print());
window.addEventListener("pagehide", () => imageUrls.forEach(url => URL.revokeObjectURL(url)));
loadCapture().catch(error => { statusEl.textContent = error.message; });
