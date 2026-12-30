const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "../extension", file), "utf8");

test("camera batches points and sends pen-up after the points", async () => {
    const camera = read("air-camera.js");
    const transport = camera.slice(camera.indexOf("function pumpAirMessages()"), camera.indexOf("function tick(token)"));
    const sent = [];
    let release;
    const context = vm.createContext({
        send: message => {
            sent.push(JSON.parse(JSON.stringify(message)));
            if (sent.length === 1) return new Promise(resolve => { release = resolve; });
            return Promise.resolve({ ok: true });
        }
    });
    vm.runInContext("let outbound = [], pumping = false, transportError = null, pending = Promise.resolve();\n" + transport, context);
    vm.runInContext("queueAirPoint({x: 1}); queueAirPoint({x: 2}); queueAirPoint({x: 3}); queueAirEnd();", context);
    release({ ok: true });
    await vm.runInContext("pending", context);
    assert.deepEqual(sent, [
        { type: "AIR_PEN_POINTS", points: [{ x: 1 }] },
        { type: "AIR_PEN_POINTS", points: [{ x: 2 }, { x: 3 }] },
        { type: "AIR_PEN_END" }
    ]);
});

test("air points draw incrementally and save as a single stroke", async () => {
    let listener, saved, cursorElement;
    const curves = [];
    const context = vm.createContext({
        document: {
            createElement() {
                return { style: {}, dataset: {}, setAttribute() {}, remove() { this.removed = true; } };
            },
            documentElement: { appendChild(element) { cursorElement = element; } }
        },
        setTimeout: () => 1, clearTimeout() {},
        window: { innerWidth: 100, innerHeight: 100, scrollX: 10, scrollY: 20, addEventListener() {} },
        scrollX: 10, scrollY: 20,
        ctx: {
            beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
            quadraticCurveTo(...args) { curves.push(args); }
        },
        crypto: { randomUUID: () => "stroke" },
        penColor: "#123456", penWidth: 4, strokes: [], drawingKey: "drawing:test",
        redrawStrokes() {},
        chrome: {
            runtime: { onMessage: { addListener(fn) { listener = fn; } } },
            storage: { local: { set: async value => { saved = JSON.parse(JSON.stringify(value)); } } }
        }
    });
    const content = read("content.js");
    vm.runInContext(content.slice(content.indexOf("function drawStroke(stroke)"), content.indexOf("function redrawStrokes()")), context);
    vm.runInContext(read("air-drawing.js"), context);
    let response;
    listener({ type: "AIR_PEN_POINTS", points: [{ x: 0.1, y: 0.2 }, { x: 0.2, y: 0.4 }, { x: 0.3, y: 0.2 }] }, {}, value => { response = value; });
    assert.equal(response.ok, true);
    assert.equal(curves.length, 1);
    assert.equal(cursorElement.style.left, "30px");
    assert.equal(cursorElement.style.top, "20px");
    listener({ type: "AIR_PEN_CURSOR", point: { x: 0.8, y: 0.1 } }, {}, () => {});
    assert.equal(cursorElement.style.left, "80px");
    assert.equal(cursorElement.dataset.drawing, "false");
    listener({ type: "AIR_PEN_HIDE" }, {}, () => {});
    assert.equal(cursorElement.removed, true);
    await vm.runInContext("finishAirStroke()", context);
    assert.equal(saved["drawing:test"].length, 1);
    assert.deepEqual(saved["drawing:test"][0].points, [{ x: 20, y: 40 }, { x: 30, y: 60 }, { x: 40, y: 40 }]);
});


test("hold control lifts immediately and small tracking noise stays inside the dead zone", () => {
    let time = 0;
    const context = vm.createContext({ performance: { now: () => time } });
    vm.runInContext(read("air-gesture.js").replace("export function getGesture", "function getGesture"), context);
    const hand = (x, thumbX = 0.8) => {
        const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
        points[0] = { x: 0.5, y: 0.8 };
        points[9] = { x: 0.5, y: 0.5 };
        points[8] = { x, y: 0.3 };
        points[4] = { x: thumbX, y: 0.3 };
        return points;
    };
    const initial = context.getGesture(hand(0.5), true);
    assert.equal(initial.drawing, true);
    for (let i = 0; i < 20; i++) {
        time += 16;
        const result = context.getGesture(hand(0.5 + (i % 2 ? 0.0001 : -0.0001)), true);
        assert.equal(result.x, initial.x);
    }
    time += 16;
    assert.equal(context.getGesture(hand(0.5, 0.5), false).drawing, false);
    assert.equal(context.getGesture(null, true), null);
});
