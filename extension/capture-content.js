// Temporarily prepare the source page for a visual export.
let visualSession = null;

// Recognize common promotional headings without relying on a site's class names.
function promotionalHeadingKind(text) {
    const title = String(text || "").replace(/\s+/g, " ").trim().replace(/[:.!?]+$/, "").toLowerCase();
    if (/^(keep exploring|explore more|read more|related (articles|topics|content|resources)|recommended (articles|reading|resources)|more (articles|resources|topics))$/.test(title) ||
        /^(all )?([\w-]+ ){0,4}product trials$/.test(title)) return "promotional";
    if (/^([\w-]+ ){0,4}resources$/.test(title)) return "resources";
    return null;
}

function headingLevel(element) {
    const tag = /^H([1-6])$/.exec(element.tagName);
    return tag ? Number(tag[1]) : Number(element.getAttribute("aria-level") || 2);
}

function findPromotionalSections(root) {
    const headingSelector = "h1,h2,h3,h4,h5,h6,[role='heading']";
    if (!root.querySelectorAll) return [];
    const sections = [];
    for (const heading of root.querySelectorAll(headingSelector)) {
        const kind = promotionalHeadingKind(heading.textContent);
        if (!kind) continue;
        const level = headingLevel(heading);
        let best = null;
        for (let candidate = heading.parentElement; candidate && candidate !== root; candidate = candidate.parentElement) {
            if (["ARTICLE", "MAIN"].includes(candidate.tagName) || candidate.getAttribute?.("role") === "main") break;
            if (best && String(candidate.textContent || "").length - String(best.textContent || "").length > 80) break;
            const headings = Array.from(candidate.querySelectorAll(headingSelector));
            if (headings[0] !== heading || headings.slice(1).some(other => headingLevel(other) <= level)) break;

            // Never include introductory content that appears before the matching heading.
            const before = document.createRange();
            before.selectNodeContents(candidate);
            before.setEndBefore(heading);
            if (before.toString().trim() || before.cloneContents().querySelector("img,video,svg,canvas")) break;

            const links = candidate.querySelectorAll("a[href],button").length;
            if (links >= (kind === "resources" ? 2 : 1)) best = candidate;
        }
        if (best) sections.push(best);
    }
    return sections;
}


// Keep layout coordinates unchanged while hiding unwanted elements. Only skip a
// vertical band when it spans the content width and contains no saved marks.
function findCaptureExclusions(root, bounds, annotations) {
    const selector = [
        "body > header", "nav", "footer", "aside", '[role="banner"]',
        '[role="navigation"]', '[role="complementary"]', '[class*="advert"]',
        '[id*="advert"]', '[class*="ad-banner"]', '[class*="ad-slot"]',
        '[class*="ad-container"]', '[class*="cookie"]', '[class*="newsletter"]',
        '[class*="related"]', '[class*="social-share"]', '[class*="share-tools"]',
        '[class*="breadcrumb"]', '[class*="pagination"]', '[class*="comments"]',
        '[id="comments"]', "#margin-picker"
    ].join(",");
    const ranges = annotations.map(item => savedRanges.get(item.id)?.range || findRange(item)).filter(Boolean);
    const strokeBounds = [];
    for (const stroke of strokes) {
        if (!stroke.points?.length) continue;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const point of stroke.points) {
            left = Math.min(left, point.x); right = Math.max(right, point.x);
            top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
        }
        const margin = (Number(stroke.width) || 4) / 2 + 2;
        strokeBounds.push({ left: left - margin, right: right + margin, top: top - margin, bottom: bottom + margin });
    }
    const hidden = [], bands = [];
    const width = bounds.right - bounds.left;
    const candidates = new Set([...document.querySelectorAll(selector), ...findPromotionalSections(root)]);
    for (const element of candidates) {
        if (element === root || element.contains(root)) continue;
        if (ranges.some(range => range.intersectsNode(element))) continue;
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const docRect = { left: rect.left + scrollX, right: rect.right + scrollX,
            top: rect.top + scrollY, bottom: rect.bottom + scrollY };
        if (strokeBounds.some(stroke => stroke.left <= docRect.right && stroke.right >= docRect.left &&
            stroke.top <= docRect.bottom && stroke.bottom >= docRect.top)) continue;
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") continue;
        hidden.push(element);
        if (!root.contains(element) || ["fixed", "sticky", "absolute"].includes(style.position)) continue;
        if (rect.left > bounds.left + width * 0.08 || rect.right < bounds.right - width * 0.08) continue;
        const start = Math.max(bounds.top, Math.ceil(docRect.top));
        const end = Math.min(bounds.bottom, Math.floor(docRect.bottom));
        if (end > start) bands.push({ start, end });
    }
    bands.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const band of bands) {
        const last = merged[merged.length - 1];
        if (last && band.start <= last.end) last.end = Math.max(last.end, band.end);
        else merged.push({ ...band });
    }
    return { hidden, bands: merged };
}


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
        #margin-air-cursor, [data-margin-capture-hidden], [data-margin-capture-hidden] * {
            visibility: hidden !important;
        }`;
    visualSession = {
        x: scrollX, y: scrollY, style, penEnabled: drawingEnabled,
        width: innerWidth, height: innerHeight, timer: null, hidden: []
    };
    try {
        setDrawingMode(false);

        const bounds = root.getBoundingClientRect();
        const left = Math.max(0, Math.floor(bounds.left));
        const right = Math.min(innerWidth, Math.ceil(bounds.right));
        const top = Math.max(0, Math.floor(bounds.top + scrollY));
        const bottom = Math.min(Math.ceil(bounds.bottom + scrollY),
            Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
        if (right - left < 40 || bottom <= top) throw new Error("Could not measure the page content.");
        const exclusions = findCaptureExclusions(root, { left, right, top, bottom }, annotations);
        visualSession.hidden = exclusions.hidden;
        for (const element of exclusions.hidden) element.setAttribute("data-margin-capture-hidden", "");
        document.documentElement.appendChild(style);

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
        return { left, right, top, bottom, notes, unmatched, skipRanges: exclusions.bands, viewportWidth: innerWidth, viewportHeight: innerHeight };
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
    for (const element of session.hidden) element.removeAttribute("data-margin-capture-hidden");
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
