const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadScript(file, globals) {
    const context = vm.createContext(globals);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../extension", file), "utf8"), context);
    return context;
}

test("capture slices omit skipped rows and keep note positions aligned", () => {
    const ctx = loadScript("capture.js", { setTimeout });
    const bands = [{ start: 80, end: 150 }, { start: 220, end: 240 }];
    assert.equal(JSON.stringify(ctx.captureSlices(50, 260, bands)),
        JSON.stringify([{ start: 50, end: 80 }, { start: 150, end: 220 }, { start: 240, end: 260 }]));
    assert.equal(ctx.capturePosition(250, 0, bands), 160);
    assert.equal(ctx.capturePosition(100, 0, bands), 80);
});

test("only full-width unmarked sections become skipped bands", () => {
    const element = (name, left, right, top, bottom, position = "static") => ({
        name, contains: () => false,
        getBoundingClientRect: () => ({ left, right, top, bottom, width: right - left, height: bottom - top }),
        style: { display: "block", visibility: "visible", position }
    });
    const footer = element("footer", 0, 100, 200, 250);
    const sidebar = element("sidebar", 80, 100, 20, 160);
    const marked = element("marked", 0, 100, 260, 290);
    const drawn = element("drawn", 0, 100, 300, 330);
    const sticky = element("sticky", 0, 100, 0, 10, "sticky");
    const root = { contains: () => true };
    const ctx = loadScript("capture-content.js", {
        chrome: { runtime: { onMessage: { addListener() {} } } },
        window: { addEventListener() {} }, scrollX: 0, scrollY: 0,
        document: { querySelectorAll: () => [footer, sidebar, marked, drawn, sticky] },
        getComputedStyle: el => el.style,
        savedRanges: new Map([["a", { range: { intersectsNode: el => el === marked } }]]),
        findRange: () => null,
        strokes: [{ width: 4, points: [{ x: 50, y: 310 }] }]
    });
    const result = ctx.findCaptureExclusions(root, { left: 0, right: 100, top: 0, bottom: 400 }, [{ id: "a" }]);
    assert.equal(result.hidden.map(el => el.name).join(","), "footer,sidebar,sticky");
    assert.equal(JSON.stringify(result.bands), JSON.stringify([{ start: 200, end: 250 }]));
});

test("stitching skips excluded rows without losing the remaining content", async () => {
    let scroll = 0, stored, ended = false;
    const rows = [];
    class FakeImage {
        constructor() { this.width = 100; this.height = 100; }
        async decode() {}
    }
    class FakeCanvas {
        constructor() {
            this.width = 0; this.height = 0;
            const canvas = this;
            this.context = {
                drawImage(image, sx, sy, sw, sh) {
                    if (image instanceof FakeImage) {
                        for (let y = sy; y < sy + sh; y++) rows.push(image.scroll + y);
                    }
                },
                getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
                measureText(text) { return { width: text.length * 6 }; },
                fillRect() {}, strokeRect() {}, fillText() {}, beginPath() {}, arc() {}, fill() {},
                clearRect() {}
            };
            this.context.canvas = canvas;
        }
        getContext() { return this.context; }
        toBlob(callback) { callback({ size: 1, type: "image/png" }); }
    }
    const ctx = loadScript("capture.js", {
        URL, setTimeout: callback => callback(), Image: class extends FakeImage {
            constructor() { super(); this.scroll = scroll; }
        },
        document: { createElement: () => new FakeCanvas() },
        crypto: { randomUUID: () => "test" },
        MarginCaptureStore: { put: async (id, value) => { stored = value; } },
        chrome: { tabs: {
            query: async () => [{ id: 1, url: "https://example.com/" }],
            captureVisibleTab: async () => "data:image/png;base64,test",
            sendMessage: async (id, message) => {
                if (message.type === "PREPARE_VISUAL_CAPTURE") return {
                    ok: true, left: 0, right: 100, top: 0, bottom: 300,
                    skipRanges: [{ start: 80, end: 150 }], notes: [], unmatched: []
                };
                if (message.type === "SCROLL_VISUAL_CAPTURE") {
                    scroll = Math.min(message.y, 200);
                    return { ok: true, scrollY: scroll, viewportWidth: 100, viewportHeight: 100 };
                }
                if (message.type === "END_VISUAL_CAPTURE") ended = true;
                return { ok: true };
            }
        } }
    });
    await ctx.captureNotebook({ id: 1, windowId: 1 }, "https://example.com/", [], "", () => {});
    assert.deepEqual(rows, [...Array.from({ length: 80 }, (_, i) => i),
        ...Array.from({ length: 150 }, (_, i) => i + 150)]);
    assert.equal(stored.pages.length, 2);
    assert.equal(ended, true);
});

test("promotional headings are recognized without matching ordinary article headings", () => {
    const ctx = loadScript("capture-content.js", {
        chrome: { runtime: { onMessage: { addListener() {} } } },
        window: { addEventListener() {} }
    });
    assert.equal(ctx.promotionalHeadingKind("All Red Hat product trials"), "promotional");
    assert.equal(ctx.promotionalHeadingKind("Keep exploring"), "promotional");
    assert.equal(ctx.promotionalHeadingKind("Integration resources"), "resources");
    assert.equal(ctx.promotionalHeadingKind("What is an API?"), null);
    assert.equal(ctx.promotionalHeadingKind("How to use product trials in testing"), null);
});

test("promotional sections stop at peer headings and require resource links", () => {
    const heading = text => ({ textContent: text, tagName: "H2", getAttribute: () => null });
    const promo = heading("Keep exploring");
    const resources = heading("Integration resources");
    const ordinary = heading("What is REST?");
    const noLinks = heading("Additional resources");
    function section(headings, links, beforeText = "") {
        return {
            beforeText, parentElement: null,
            querySelectorAll: selector => selector === "a[href],button" ? Array(links).fill({}) : headings
        };
    }
    const promoSection = section([promo], 3);
    const resourceSection = section([resources], 2);
    const noLinksSection = section([noLinks], 0);
    const root = { querySelectorAll: () => [ordinary, promo, resources, noLinks] };
    const wrapper = section([ordinary, promo, resources, noLinks], 6);
    wrapper.parentElement = root;
    for (const [h, s] of [[promo, promoSection], [resources, resourceSection], [noLinks, noLinksSection]]) {
        h.parentElement = s;
        s.parentElement = wrapper;
    }
    const ctx = loadScript("capture-content.js", {
        chrome: { runtime: { onMessage: { addListener() {} } } },
        window: { addEventListener() {} },
        document: { createRange: () => {
            let candidate;
            return {
                selectNodeContents: node => { candidate = node; }, setEndBefore() {},
                toString: () => candidate.beforeText,
                cloneContents: () => ({ querySelector: () => null })
            };
        } }
    });
    const result = ctx.findPromotionalSections(root);
    assert.equal(result.length, 2);
    assert.equal(result[0], promoSection);
    assert.equal(result[1], resourceSection);
});

