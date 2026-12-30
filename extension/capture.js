// Return only the source rows that belong in the notebook.
function captureSlices(start, end, bands) {
    const slices = [];
    let cursor = start;
    for (const band of bands) {
        if (band.end <= cursor) continue;
        if (band.start >= end) break;
        if (band.start > cursor) slices.push({ start: cursor, end: Math.min(end, band.start) });
        cursor = Math.max(cursor, band.end);
        if (cursor >= end) break;
    }
    if (cursor < end) slices.push({ start: cursor, end });
    return slices;
}

function capturePosition(y, top, bands) {
    let position = y - top;
    for (const band of bands) {
        if (band.start >= y) break;
        position -= Math.max(0, Math.min(y, band.end) - Math.max(top, band.start));
    }
    return position;
}


const captureDelay = ms => new Promise(resolve => setTimeout(resolve, ms));

function captureCanvasBlob(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(new Error("Could not prepare a PDF page.")), "image/png"));
}

function wrapCaptureText(ctx, text, width) {
    const lines = [];
    for (const paragraph of String(text).split("\n")) {
        let line = "";
        for (const char of paragraph) {
            if (line && ctx.measureText(line + char).width > width) {
                const space = line.lastIndexOf(" ");
                if (space > line.length / 2) {
                    lines.push(line.slice(0, space));
                    line = line.slice(space + 1);
                } else {
                    lines.push(line);
                    line = "";
                }
            }
            line += char;
        }
        lines.push(line);
    }
    return lines;
}

// Prefer a blank row near the page boundary so text is less likely to be cut in half.
function findCaptureBreak(canvas, contentWidth, scale) {
    const height = canvas.height;
    const band = Math.min(height - 1, Math.round(70 * scale));
    const data = canvas.getContext("2d").getImageData(0, height - band - 1, contentWidth, band + 1).data;
    const stride = contentWidth * 4;
    for (let row = band; row >= 0; row--) {
        const start = row * stride;
        const r = data[start], g = data[start + 1], b = data[start + 2];
        let different = 0, samples = 0;
        for (let x = 0; x < contentWidth; x += Math.max(1, Math.floor(scale * 3))) {
            const i = start + x * 4;
            if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > 35) different++;
            samples++;
        }
        if (different / samples < 0.015) return height - band - 1 + row;
    }
    return height;
}

async function captureNotebook(tab, pageUrl, annotations, pageNote, onProgress) {
    const send = message => chrome.tabs.sendMessage(tab.id, message);
    async function checkTab() {
        const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
        if (active?.id !== tab.id || !active.url || new URL(active.url).href.split("#")[0] !== pageUrl) {
            throw new Error("The source tab changed. Keep it active during capture.");
        }
    }
    let prepared = false;
    try {
        await checkTab();
        const plan = await send({ type: "PREPARE_VISUAL_CAPTURE", annotations });
        if (!plan?.ok) throw new Error(plan?.error || "Refresh the source page and try again.");
        prepared = true;
        const bands = plan.skipRanges || [];
        let cursor = plan.top, canvas = null, pageOffset = 0, pageStart = 0;
        let pageHeight = 0, contentWidth = 0, gutter = 0, scale = 1, nextNote = 0;
        let lastCapture = 0, frames = 0;
        const pages = [], extraNotes = [...(plan.unmatched || [])];

        async function flushPage(cut = pageOffset, final = false) {
            if (!canvas || !pageOffset) return;
            const ctx = canvas.getContext("2d");
            let usedHeight = cut, nextCardY = 6 * scale;
            const cardLimit = final ? pageHeight : cut;
            const fontSize = Math.max(12, Math.round(13 * scale));
            const padding = Math.round(8 * scale);
            const lineHeight = Math.round(18 * scale);
            ctx.fillStyle = "#f1f5f9";
            if (gutter) ctx.fillRect(contentWidth, 0, gutter, pageHeight);
            ctx.font = fontSize + "px system-ui, sans-serif";
            ctx.textBaseline = "top";
            while (nextNote < plan.notes.length) {
                const note = plan.notes[nextNote];
                const anchorY = Math.round(capturePosition(note.y, plan.top, bands) * scale) - pageStart;
                if (anchorY >= cut) break;
                const number = nextNote + 1;
                nextNote++;
                const lines = wrapCaptureText(ctx, number + ". " + note.text, gutter - padding * 2);
                const shown = lines.slice(0, 10);
                const height = shown.length * lineHeight + padding * 2;
                const y = Math.max(padding, nextCardY, Math.min(anchorY, cardLimit - height - padding));
                if (!gutter || y + height + padding > cardLimit) {
                    extraNotes.push({ text: note.quote, note: note.text });
                    continue;
                }
                const x = contentWidth + padding / 2;
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(x, y, gutter - padding, height);
                ctx.strokeStyle = "#2563eb";
                ctx.lineWidth = Math.max(1, scale);
                ctx.strokeRect(x, y, gutter - padding, height);
                ctx.fillStyle = "#172554";
                shown.forEach((line, index) => ctx.fillText(line, x + padding, y + padding + index * lineHeight));
                const markerX = Math.max(5 * scale, Math.min(contentWidth - 5 * scale, note.x * scale));
                const markerY = Math.max(5 * scale, Math.min(pageHeight - 5 * scale, anchorY));
                ctx.beginPath();
                ctx.arc(markerX, markerY, 5 * scale, 0, Math.PI * 2);
                ctx.fillStyle = "#2563eb";
                ctx.fill();
                ctx.fillStyle = "#ffffff";
                ctx.font = Math.round(8 * scale) + "px system-ui, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(String(number), markerX, markerY);
                ctx.textAlign = "left";
                ctx.textBaseline = "top";
                ctx.font = fontSize + "px system-ui, sans-serif";
                nextCardY = y + height + padding;
                usedHeight = Math.max(usedHeight, nextCardY);
                if (lines.length > shown.length) extraNotes.push({ text: note.quote, note: note.text });
            }
            const output = document.createElement("canvas");
            output.width = canvas.width;
            output.height = Math.min(pageHeight, usedHeight);
            output.getContext("2d").drawImage(canvas, 0, 0);
            pages.push(await captureCanvasBlob(output));
            const remaining = pageOffset - cut;
            let tail = null;
            if (remaining > 0) {
                tail = document.createElement("canvas");
                tail.width = contentWidth;
                tail.height = remaining;
                tail.getContext("2d").drawImage(canvas, 0, cut, contentWidth, remaining, 0, 0, contentWidth, remaining);
            }
            pageStart += cut;
            pageOffset = remaining;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (tail) ctx.drawImage(tail, 0, 0);
        }

        while (cursor < plan.bottom) {
            const skipped = bands.find(band => cursor >= band.start && cursor < band.end);
            if (skipped) { cursor = skipped.end; continue; }
            if (++frames > 200) throw new Error("This page is too long for one capture.");
            onProgress("Capturing " + Math.round((cursor - plan.top) / (plan.bottom - plan.top) * 100) + "%…");
            await checkTab();
            const position = await send({ type: "SCROLL_VISUAL_CAPTURE", y: cursor });
            if (!position?.ok) throw new Error(position?.error || "Could not scroll the page.");
            await captureDelay(Math.max(150, 800 - (Date.now() - lastCapture)));
            await checkTab();
            lastCapture = Date.now();
            const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
            await checkTab();
            const image = new Image();
            image.src = data;
            await image.decode();
            const scaleX = image.width / position.viewportWidth;
            const scaleY = image.height / position.viewportHeight;
            const start = Math.max(cursor, position.scrollY);
            const end = Math.min(plan.bottom, position.scrollY + position.viewportHeight);
            if (start > cursor + 1 || end <= cursor) throw new Error("The page could not scroll through all content.");
            const sx = Math.round(plan.left * scaleX);
            const sw = Math.round(plan.right * scaleX) - sx;
            const sy = Math.round((start - position.scrollY) * scaleY);

            if (sw < 1) throw new Error("The capture area is empty.");
            if (!canvas) {
                scale = scaleY;
                contentWidth = sw;
                gutter = plan.notes.length ? Math.round(220 * scaleX) : 0;
                pageHeight = Math.round((contentWidth + gutter) * 1.25);
                canvas = document.createElement("canvas");
                canvas.width = contentWidth + gutter;
                canvas.height = pageHeight;
            }
            if (sw !== contentWidth || Math.abs(scaleY - scale) > 0.01) throw new Error("The page size changed during capture.");
            const ctx = canvas.getContext("2d");
            for (const slice of captureSlices(start, end, bands)) {
                const sourceY = Math.round((slice.start - position.scrollY) * scaleY);
                const sourceEnd = Math.round((slice.end - position.scrollY) * scaleY);
                let offset = 0;
                while (offset < sourceEnd - sourceY) {
                    const amount = Math.min(pageHeight - pageOffset, sourceEnd - sourceY - offset);
                    ctx.drawImage(image, sx, sourceY + offset, sw, amount, 0, pageOffset, sw, amount);
                    offset += amount;
                    pageOffset += amount;
                    if (pageOffset === pageHeight) await flushPage(findCaptureBreak(canvas, contentWidth, scale));
                }
            }
            cursor = end;
        }
        await flushPage(pageOffset, true);
        if (!pages.length) throw new Error("No content remained after filtering the page.");
        while (nextNote < plan.notes.length) {
            const note = plan.notes[nextNote++];
            extraNotes.push({ text: note.quote, note: note.text });
        }
        const id = crypto.randomUUID();
        await MarginCaptureStore.put(id, {
            url: pageUrl, title: tab.title || pageUrl, pages, pageNote: pageNote || "",
            extraNotes, createdAt: new Date().toISOString()
        });
        return id;
    } finally {
        if (prepared) await send({ type: "END_VISUAL_CAPTURE" }).catch(() => {});
    }
}
