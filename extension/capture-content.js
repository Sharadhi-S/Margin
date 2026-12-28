// Temporarily prepare the source page for a visual export.
let visualSession = null;

function prepareVisualCapture(annotations) {
    if (visualSession || currentStroke) throw new Error("Finish the current drawing or capture first.");
    const candidates = Array.from(document.querySelectorAll("article, main, [role='main']"));
    let root = candidates[0] || document.body;
    let bestScore = -1;
    for (const candidate of candidates) {
        const score = annotations.filter(item => {
            const range = savedRanges.get(item.id)?.range || findRange(item);
            return range && candidate.contains(range.startContainer) && candidate.contains(range.endContainer);
        }).length;
        if (score > bestScore) { root = candidate; bestScore = score; }
    }
    const style = document.createElement("style");
    style.textContent = `
        html, body { scroll-behavior: auto !important; scroll-snap-type: none !important; }
        body > header, body > nav, body > footer, nav, aside, [role="banner"],
        [role="navigation"], [role="complementary"], [class*="advert"], [id*="advert"],
        [class*="ad-banner"], [class*="cookie"], [class*="newsletter"], [class*="related"],
        #margin-picker,
        body > header *, body > nav *, body > footer *, nav *, aside *,
        [role="banner"] *, [role="navigation"] *, [role="complementary"] *,
        [class*="advert"] *, [id*="advert"] *, [class*="ad-banner"] *,
        [class*="cookie"] *, [class*="newsletter"] *, [class*="related"] * {
            visibility: hidden !important;
        }`;
    visualSession = {
        x: scrollX, y: scrollY, style, penEnabled: drawingEnabled,
        width: innerWidth, height: innerHeight, timer: null
    };
    try {
        setDrawingMode(false);
        document.documentElement.appendChild(style);
        const bounds = root.getBoundingClientRect();
        const left = Math.max(0, Math.floor(bounds.left));
        const right = Math.min(innerWidth, Math.ceil(bounds.right));
        const top = Math.max(0, Math.floor(bounds.top + scrollY));
        const bottom = Math.min(Math.ceil(bounds.bottom + scrollY),
            Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
        if (right - left < 40 || bottom <= top) throw new Error("Could not measure the page content.");

        const notes = [], unmatched = [];
        for (const item of annotations) {
            restoreHighlight(item);
            if (!item.note?.trim()) continue;
            const range = savedRanges.get(item.id)?.range || findRange(item);
            const rects = range ? Array.from(range.getClientRects()).filter(r => r.width && r.height) : [];
            const rect = rects[rects.length - 1];
            if (!rect || !root.contains(range.startContainer)) {
                unmatched.push({ text: item.text, note: item.note });
                continue;
            }
            notes.push({ text: item.note, quote: item.text,
                x: Math.max(0, Math.min(right - left, rect.right - left)),
                y: Math.max(top, Math.min(bottom - 1, rect.bottom + scrollY)) });
        }
        notes.sort((a, b) => a.y - b.y);
        resetVisualWatchdog();
        return { left, right, top, bottom, notes, unmatched, viewportWidth: innerWidth, viewportHeight: innerHeight };
    } catch (error) {
        endVisualCapture();
        throw error;
    }
}

function resetVisualWatchdog() {
    if (!visualSession) return;
    clearTimeout(visualSession.timer);
    visualSession.timer = setTimeout(endVisualCapture, 20000);
}

async function scrollVisualCapture(y) {
    const session = visualSession;
    if (!session) throw new Error("Capture session ended.");
    if (innerWidth !== session.width || innerHeight !== session.height) {
        throw new Error("The browser size changed during capture.");
    }
    resetVisualWatchdog();
    window.scrollTo({ left: session.x, top: y, behavior: "instant" });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    redrawStrokes();
    await new Promise(resolve => requestAnimationFrame(resolve));
    return { scrollY, viewportWidth: innerWidth, viewportHeight: innerHeight };
}

function endVisualCapture() {
    if (!visualSession) return;
    const session = visualSession;
    visualSession = null;
    clearTimeout(session.timer);
    session.style.remove();
    setDrawingMode(session.penEnabled);
    window.scrollTo({ left: session.x, top: session.y, behavior: "instant" });
    redrawStrokes();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "PREPARE_VISUAL_CAPTURE") {
        try { sendResponse({ ok: true, ...prepareVisualCapture(message.annotations || []) }); }
        catch (error) { sendResponse({ ok: false, error: error.message }); }
    } else if (message.type === "SCROLL_VISUAL_CAPTURE") {
        scrollVisualCapture(message.y)
            .then(result => sendResponse({ ok: true, ...result }))
            .catch(error => sendResponse({ ok: false, error: error.message }));
        return true;
    } else if (message.type === "END_VISUAL_CAPTURE") {
        endVisualCapture();
        sendResponse({ ok: true });
    }
});
window.addEventListener("pagehide", endVisualCapture);
