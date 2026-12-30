let airInputMode = "pinch";
let airClutchDown = false;
let airPageCursor = null;
let airCursorTimer = null;

function hideAirCursor() {
    if (airInputMode === "hold" && airClutchDown) setAirClutch(false);
    clearTimeout(airCursorTimer);
    airPageCursor?.remove();
    airPageCursor = null;
}

function showAirCursor(point, drawing) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    if (!airPageCursor) {
        airPageCursor = document.createElement("div");
        airPageCursor.id = "margin-air-cursor";
        airPageCursor.setAttribute("aria-hidden", "true");
        document.documentElement.appendChild(airPageCursor);
    }
    const x = Math.max(0, Math.min(1, point.x));
    const y = Math.max(0, Math.min(1, point.y));
    airPageCursor.style.left = (x * window.innerWidth) + "px";
    airPageCursor.style.top = (y * window.innerHeight) + "px";
    airPageCursor.dataset.drawing = String(Boolean(drawing));
    clearTimeout(airCursorTimer);
    // Remove the cursor if the panel closes or tracking stops unexpectedly.
    airCursorTimer = setTimeout(hideAirCursor, 1500);
}


function setAirClutch(down, notify = true) {
    if (airInputMode !== "hold" || airClutchDown === down) return;
    airClutchDown = down;
    if (!down) finishAirStroke().catch(console.error);
    if (notify) chrome.runtime.sendMessage({ type: "AIR_HOLD_STATE", down }).catch(() => {});
}

window.addEventListener("keydown", event => {
    if (airInputMode !== "hold" || event.code !== "Space" || event.repeat ||
        event.target?.closest?.("input, textarea, select, button, [contenteditable]")) return;
    event.preventDefault();
    setAirClutch(true);
}, true);
window.addEventListener("keyup", event => {
    if (event.code === "Space" && airClutchDown) {
        event.preventDefault();
        setAirClutch(false);
    }
}, true);
window.addEventListener("blur", () => { if (airClutchDown) setAirClutch(false); });

let airStroke = null;

function drawLatestAirCurve(stroke) {
    const points = stroke.points;
    if (points.length === 1) { drawStroke(stroke); return; }
    const last = points[points.length - 1];
    const previous = points[points.length - 2];
    const before = points[points.length - 3];
    const start = before
        ? { x: (before.x + previous.x) / 2, y: (before.y + previous.y) / 2 }
        : previous;
    const end = { x: (previous.x + last.x) / 2, y: (previous.y + last.y) / 2 };

    ctx.beginPath();
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = "round";
    ctx.moveTo(start.x - scrollX, start.y - scrollY);
    if (before) {
        ctx.quadraticCurveTo(previous.x - scrollX, previous.y - scrollY, end.x - scrollX, end.y - scrollY);
    } else {
        ctx.lineTo(end.x - scrollX, end.y - scrollY);
    }
    ctx.stroke();
}

function applyAirPoint(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    if (!airStroke) {
        airStroke = { id: crypto.randomUUID(), color: penColor, width: penWidth, points: [] };
    }
    airStroke.points.push({
        x: Math.max(0, Math.min(1, point.x)) * window.innerWidth + window.scrollX,
        y: Math.max(0, Math.min(1, point.y)) * window.innerHeight + window.scrollY
    });
    drawLatestAirCurve(airStroke);
}

async function finishAirStroke() {
    if (!airStroke) return;
    const completed = airStroke;
    airStroke = null;
    strokes.push(completed);
    redrawStrokes();
    await chrome.storage.local.set({ [drawingKey]: strokes });
}

window.addEventListener("scroll", () => { if (airStroke) drawStroke(airStroke); }, true);
window.addEventListener("resize", () => { if (airStroke) drawStroke(airStroke); });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "AIR_PEN_MODE") {
        if (airClutchDown) setAirClutch(false, false);
        airInputMode = ["hold", "pinch"].includes(message.mode) ? message.mode : "off";
        if (airInputMode === "off") hideAirCursor();
        sendResponse({ ok: true });
    } else if (message.type === "AIR_PEN_CLUTCH") {
        setAirClutch(Boolean(message.down), false);
        sendResponse({ ok: true });
    } else if (message.type === "AIR_PEN_POINTS" || message.type === "AIR_PEN_POINT") {
        if (airInputMode === "off" || (airInputMode === "hold" && !airClutchDown)) {
            sendResponse({ ok: true });
            return;
        }
        try {
            const points = message.type === "AIR_PEN_POINTS" ? message.points : [message.point];
            for (const point of points || []) applyAirPoint(point);
            if (points?.length) showAirCursor(points[points.length - 1], true);
            sendResponse({ ok: true });
        } catch (error) {
            sendResponse({ ok: false, error: error.message });
        }
    } else if (message.type === "AIR_PEN_CURSOR") {
        if (airInputMode !== "off") showAirCursor(message.point, false);
        sendResponse({ ok: true });
    } else if (message.type === "AIR_PEN_HIDE") {
        hideAirCursor();
        sendResponse({ ok: true });
    } else if (message.type === "AIR_PEN_END") {
        finishAirStroke()
            .then(() => sendResponse({ ok: true }))
            .catch(error => sendResponse({ ok: false, error: error.message }));
        return true;
    }
});
