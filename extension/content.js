const colors = {
    yellow: "#fef08a",
    green: "#bbf7d0",
    pink: "#fbcfe8",
    lavender: "#e6e6fa"


};

const pageUrl = getPageUrl();

let picker = null;
let selectedRange = null;

const highlights = {}

for (const color of Object.keys(colors)) {
    highlights[color] = new Highlight();
    CSS.highlights.set(`margin-${color}`, highlights[color]);
}

const savedRanges = new Map();

function getPageUrl() {
    const url = new URL(location.href);
    url.hash = "";
    return url.href;
}

function getTextNodes() {
    const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT
    );


    const nodes = [];
    let node;

    while ((node = walker.nextNode())) {
        const parent = node.parentElement;

        if (!parent) continue;

        if (parent.closest(
            "script, style, noscript, textarea, " + "input, [contenteditable], #margin-picker"
        )) {
            continue;
        }

        nodes.push(node);
    }

    return nodes;
}

function getTextAnchor(range) {
    const nodes = getTextNodes();
    let fullText = "";
    let start = null;
    let end = null;

    for (const node of nodes) {
        const offset = fullText.length;

        fullText += node.textContent;

        if (!range.intersectsNode(node)) continue;

        const from = node === range.startContainer
            ? range.startOffset
            : 0;

        const to = node === range.endContainer
            ? range.endOffset
            : node.length;

        if (from >= to) continue;

        if (start === null) {
            start = offset + from;
        }

        end = offset + to;
    }

    if (start === null || end === null) return null;

    return {
        text: fullText.slice(start, end),
        prefix: fullText.slice(Math.max(0, start - 40), start),
        suffix: fullText.slice(end, end + 40)
    };
}

function findRange(annotation) {
    const nodes = getTextNodes();
    const fullText = nodes.map(node => node.textContent).join("");

    if (!annotation.text) return null;

    const matches = [];
    let position = fullText.indexOf(annotation.text);

    while (position !== -1) {
        matches.push(position);

        position = fullText.indexOf(
            annotation.text,
            position + annotation.text.length
        );
    }

    if (matches.length === 0) return null;

    let start = matches[0];

    if (matches.length > 1) {
        const matchingContext = matches.filter(index => {
            const before = fullText.slice(0, index);
            const after = fullText.slice(
                index + annotation.text.length
            );

            return Boolean(annotation.prefix || annotation.suffix) &&
                before.endsWith(annotation.prefix || "") &&
                after.startsWith(annotation.suffix || "");
        });

        if (matchingContext.length != 1) return null;

        start= matchingContext[0];
    }

    const end = start + annotation.text.length;
    const range = document.createRange();

    let offset = 0;
    let foundStart = false;

    for (const node of nodes) {
        const nextOffset = offset + node.length;

        if (!foundStart && start < nextOffset) {
            range.setStart(node, start - offset);
            foundStart = true;
        }

        if (foundStart && end <= nextOffset) {
            range.setEnd(node, end - offset);
            return range;
        }

        offset = nextOffset;
    }

    return null;
}

function paintHighlight(annotation, range) {
    const color = annotation.color || "yellow";

    if (!highlights[color]) return;

    highlights[color].add(range);

    savedRanges.set(annotation.id, {
        range,
        color
    });
}

async function saveHighlight(color) {
    if (!selectedRange) return;

    const range = selectedRange.cloneRange();
    const anchor = getTextAnchor(range);

    if (!anchor || !anchor.text.trim()) return;

    const annotation = {
        id: crypto.randomUUID(),
        url: pageUrl,
        text: anchor.text,
        prefix: anchor.prefix,
        suffix:anchor.suffix,
        color,
        note: "",
        createdAt: new Date().toISOString()
    };

    await chrome.storage.local.set({
        [`annotation_${annotation.id}`]: annotation
    });
    
    paintHighlight(annotation, range);

    window.getSelection()?.removeAllRanges();
    removePicker();

}

function removePicker() {
    picker?.remove();
    picker = null;
    selectedRange = null;
}

function showPicker(range) {
    removePicker();

    selectedRange = range.cloneRange();

    const rect = range.getBoundingClientRect();

    picker = document.createElement("div");
    picker.id = "margin-picker";

    const label = document.createElement("span");
    label.textContent = "Highlight";

    picker.appendChild(label);

    for (const [ color, hex] of Object.entries(colors)) {
        const button = document.createElement("button");

        button.style.backgroundColor = hex;
        button.title = `Highlight ${color}`;
        button.setAttribute("aria-label", `Highlight ${color}`);

        button.addEventListener("mousedown", event => {
            event.preventDefault();
        });

        button.addEventListener("click", () => {
            saveHighlight(color).catch(console.error);
        });

        picker.appendChild(button);
    }

    document.body.appendChild(picker);

    const width = picker.offsetWidth;
    const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - width - 8)
    );

    const top = rect.top >= 44
        ? rect.top - 40
        : rect.bottom + 8;

    picker.style.left = `${left}px`;
    picker.style.top = `${top}px`;
}

document.addEventListener("mouseup", event => {
    if (drawingEnabled) return;
    if (picker?.contains(event.target)) return;

    const selection = window.getSelection();

    if (!selection || selection.isCollapsed) {
        removePicker();
        return;
    }

    if (!selection.toString().trim()) {
        removePicker();
        return;
    }

    const range = selection.getRangeAt(0);

    if (!document.body.contains(range.commonAncestorContainer)) {
        return;
    }

    showPicker(range);
});

document.addEventListener("mousedown", event => {
    if (!picker?.contains(event.target)) {
        removePicker();
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        removePicker();
    }
});

window.addEventListener("scroll", removePicker, true);
window.addEventListener("resize", removePicker);

function removeHighlight(id) {
    const saved = savedRanges.get(id);

    if (!saved) return;

    highlights[saved.color].delete(saved.range);
    savedRanges.delete(id);
}

function restoreHighlight(annotation) {
    if (annotation.url !== pageUrl) return;
    if (savedRanges.has(annotation.id)) return;

    const range = findRange(annotation);

    if (range) {
        paintHighlight(annotation, range);
    }
}

async function restoreHighlights() {
    const saved = await chrome.storage.local.get(null);

    for (const [key, annotation] of Object.entries(saved)) {
        if (!key.startsWith("annotation_")) continue;

        restoreHighlight(annotation);
    }
}

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    for (const [key, change] of Object.entries(changes)) {
        if (!key.startsWith("annotation_")) continue;

        const before = change.oldValue;
        const after = change.newValue;

        if (before?.url === pageUrl && !after) {
            removeHighlight(before.id);
        }

        if (after?.url === pageUrl && !before) {
            restoreHighlight(after);
        }
    }
});

chrome.runtime.onMessage.addListener(message => {
    if (message.type !== "JUMP_TO_HIGHLIGHT") return;

    const saved = savedRanges.get(message.id)

    if (!saved) return;

    const element = saved.range.startContainer.parentElement;

    element?.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
});

restoreHighlights().catch(console.error);

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");

canvas.id = "margin-drawing";

Object.assign(canvas.style, {
    position: "fixed",
    top: "0",
    left: "0",
    zIndex: "2147483646",
    pointerEvents: "none",
    touchAction: "none"
});

document.documentElement.appendChild(canvas);

let drawingEnabled = false;
let currentStroke = null;
let strokes = [];

const drawingKey = `drawing:${pageUrl}`;

function resizeCanvas() {
    const scale = window.devicePixelRatio || 1;

    canvas.width = window.innerWidth * scale;
    canvas.height = window.innerHeight * scale;
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;

    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    redrawStrokes();
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("scroll", redrawStrokes, true);

function drawStroke(stroke) {
    if (!stroke.points.length) return;

    ctx.beginPath();
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const points = stroke.points;
    const first = points[0];
    ctx.moveTo(first.x - scrollX, first.y - scrollY);

    // Quadratic curves pass smoothly between the sampled points.
    for (let i = 1; i < points.length - 1; i++) {
        const control = points[i], next = points[i + 1];
        ctx.quadraticCurveTo(
            control.x - scrollX, control.y - scrollY,
            (control.x + next.x) / 2 - scrollX,
            (control.y + next.y) / 2 - scrollY
        );
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x - scrollX + (points.length === 1 ? 0.1 : 0), last.y - scrollY);
    ctx.stroke();
}


function redrawStrokes() {
    ctx.clearRect(0, 0,window.innerWidth,window.innerHeight);

    for (const stroke of strokes) {
        drawStroke(stroke);
    }

    if (currentStroke) {
        drawStroke(currentStroke);
    }
}

function getPointerPoint(event) {
    return {
        x: event.clientX + window.scrollX,
        y: event.clientY + window.scrollY
    };
}

let penColor = "#ff0000";
let penWidth = 4;

canvas.addEventListener("pointerdown", event => {
    if (!drawingEnabled || currentStroke || event.button !== 0) return;

    canvas.setPointerCapture(event.pointerId);

    currentStroke = {
        id: crypto.randomUUID(),
        pointerId: event.pointerId,
        color: penColor,
        width: penWidth,
        points: [getPointerPoint(event)]
    };

    redrawStrokes();
});

canvas.addEventListener("pointermove", event => {
    if (!currentStroke) return;
    if (event.pointerId !== currentStroke.pointerId) return;

    currentStroke.points.push(getPointerPoint(event));

    redrawStrokes();
});

async function finishStroke(event) {
    if (!currentStroke) return;
    if (event.pointerId !== currentStroke.pointerId) return;

    const completed = currentStroke;
    currentStroke = null;

    strokes.push(completed);
    redrawStrokes();

    await chrome.storage.local.set({
        [drawingKey]: strokes
    });
}

canvas.addEventListener("pointerup", event => {
    finishStroke(event).catch(console.error);
});

canvas.addEventListener("pointercancel", event => {
    finishStroke(event).catch(console.error);
});

function setDrawingMode(enabled) {
    drawingEnabled = enabled;

    canvas.style.pointerEvents = enabled ? "auto" : "none";
    canvas.style.cursor = enabled ? "crosshair": "default";

    if (enabled) {
        removePicker();
    }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type !== "TOGGLE_DRAWING") return;

    setDrawingMode(!drawingEnabled);

    sendResponse({
        enabled: drawingEnabled
    });
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && drawingEnabled) {
        setDrawingMode(false);
        chrome.runtime.sendMessage({ type: "PEN_STATE_CHANGED", enabled: false }).catch(() => {});
    }
});

async function loadDrawings() {
    const saved = await chrome.storage.local.get(drawingKey);

    strokes = saved[drawingKey] || [];

    resizeCanvas();
}

resizeCanvas();
loadDrawings().catch(console.error);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!["PEN_SETTINGS", "UNDO_DRAWING", "CLEAR_DRAWING"]
        .includes(message.type)) {
        return;
    }
    
    if (currentStroke) {
        sendResponse({ ok: false });
        return;
    }

    if (message.type === "PEN_SETTINGS") {
        if (/^#[0-9a-f]{6}$/i.test(message.color)) {
            penColor = message.color;
        }

        if (Number.isFinite(message.width)) {
            penWidth = Math.max(1, Math.min(12,message.width));
        }

        sendResponse({ ok: true });
        return;
    }


    if (message.type !== "UNDO_DRAWING" &&
        message.type !== "CLEAR_DRAWING") {
        return;
    }

    if (message.type === "UNDO_DRAWING") {
        strokes.pop();
    } else {
        strokes = [];
    }

    redrawStrokes();

    chrome.storage.local.set({ [drawingKey]: strokes})
        .then(() => sendResponse ({ ok: true}))
        .catch(error => sendResponse({ ok: false, error: error.message}));

    return true;
});

function startSnipping() {
    const overlay = document.createElement("div");

    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "2147483647",
        cursor: "crosshair",
        background: "rgba(0, 0, 0, 0.2)",
        touchAction: "none"
    });

    const box = document.createElement("div");

    Object.assign(box.style, {
        position: "absolute",
        border: "2px solid #2563eb",
        background: "rgba(255, 255, 255, 0.15)",
        pointerEvents: "none",
        boxSizing: "border-box"
    });

    overlay.appendChild(box);
    document.documentElement.appendChild(overlay);

    let start = null;

    function getRect(event) {
        return {
            x: Math.min(start.x, event.clientX),
            y: Math.min(start.y, event.clientY),
            width: Math.abs(event.clientX - start.x),
            height: Math.abs(event.clientY - start.y)
        };
    }

    function cleanup() {
        overlay.remove();
        document.removeEventListener("keydown", onKey);
    }

    function onKey(event) {
        if (event.key === "Escape") cleanup();
    }

    document.addEventListener("keydown", onKey);

    overlay.addEventListener("pointerdown", event => {
        start = { x: event.clientX, y: event.clientY };
        overlay.setPointerCapture(event.pointerId);
    });

    overlay.addEventListener("pointermove", event => {
        if (!start) return;

        const rect = getRect(event);

        Object.assign(box.style, {
            left: `${rect.x}px`,
            top: `${rect.y}px` ,
            width: `${rect.width}px` ,
            height: `${rect.height}px`
        });
    });

    overlay.addEventListener("pointerup", async event => {
        if (!start) return;

        const rect = getRect(event);
        cleanup()

        if (rect.width < 5 || rect.height < 5) return;

        await new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
        );

        const result = await chrome.runtime.sendMessage({
            type: "SAVE_SNIP",
            rect,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight
        });

        if (!result?.ok) {
            console.error("Snip failed:", result?.error);
        }
    });

    overlay.addEventListener("pointercancel", cleanup);
}

chrome.runtime.onMessage.addListener(message => {
    if (message.type === "START_SNIP") {
        startSnipping();
    }
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "GET_PEN_STATE") {
        sendResponse({ enabled: drawingEnabled });
    }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type !== "GET_ANNOTATION_RECT") return;

    const saved = savedRanges.get(message.id);
    if (!saved || !saved.range.startContainer.isConnected) {
        sendResponse({ rect: null });
        return;
    }

    const bounds = saved.range.getBoundingClientRect();
    const width = window.innerWidth;
    const height = window.innerHeight;
    const left = Math.max(0, bounds.left - 12);
    const top = Math.max(0, bounds.top - 12);
    const right = Math.min(width, bounds.right + 12);
    const bottom = Math.min(height, bounds.bottom + 12);

    if (bounds.width <= 0 || bounds.height <= 0 ||
        bounds.right <= 0 || bounds.left >= width ||
        bounds.bottom <= 0 || bounds.top >= height ||
        right <= left || bottom <= top) {
        sendResponse({ rect: null });
        return;
    }

    sendResponse({
        rect: { x: left, y: top, width: right - left, height: bottom - top },
        viewportWidth: width,
        viewportHeight: height
    });
});
