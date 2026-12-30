import { getGesture } from "./air-gesture.js";

const startButton = document.getElementById("air-start");
const stopButton = document.getElementById("air-stop");
const video = document.getElementById("air-video");
const frame = document.getElementById("air-frame");
const frameContext = frame.getContext("2d", { alpha: false });
const preview = document.getElementById("air-preview");
const previewContext = preview.getContext("2d");
const status = document.getElementById("air-status");
const modeSelect = document.getElementById("air-mode");
const holdButton = document.getElementById("air-hold");
let activeMode = null, clutchDown = false, clutchPending = Promise.resolve();
let fpsFrames = 0, fpsSince = 0, processedFps = 0;
let stream = null, landmarker = null, tabId = null;
let running = false, stopping = false, generation = 0, lastVideoTime = -1;
let drawing = false, pending = Promise.resolve();
let outbound = [], pumping = false, transportError = null, cursorVisible = false;

function send(message) {
    if (tabId == null) return Promise.resolve();
    return chrome.tabs.sendMessage(tabId, message);
}

function showControls() {
    document.querySelector(".air-view").hidden = !running;
    startButton.disabled = running || stopping;
    stopButton.disabled = !running;
    modeSelect.disabled = running || stopping;
    holdButton.disabled = !running || activeMode !== "hold";
    holdButton.dataset.held = String(clutchDown);
}

function drawPreview(hand) {
    previewContext.clearRect(0, 0, preview.width, preview.height);
    if (!hand?.[8]) return;
    // The video preview is mirrored with CSS, so mirror its dot too.
    previewContext.beginPath();
    previewContext.arc((1 - hand[8].x) * preview.width, hand[8].y * preview.height,
        Math.max(4, frame.width * 0.012), 0, Math.PI * 2);
    previewContext.fillStyle = "#22c55e";
    previewContext.fill();
}

async function stopCamera(message = "Camera stopped.") {
    if (stopping) return;
    stopping = true;
    generation++;
    running = false;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    landmarker?.close();
    landmarker = null;
    drawing = false;
    clutchDown = false;
    activeMode = null;
    drawPreview(null);
    frameContext.clearRect(0, 0, frame.width, frame.height);
    showControls();
    cursorVisible = false;
    outbound = outbound.filter(item => item.type !== "AIR_PEN_CURSOR");
    await pending.catch(() => {});
    await send({ type: "AIR_PEN_END" }).catch(() => {});
    await clutchPending.catch(() => {});
    await send({ type: "AIR_PEN_MODE", mode: "off" }).catch(() => {});
    await send({ type: "AIR_PEN_HIDE" }).catch(() => {});
    tabId = null;
    stopping = false;
    showControls();
    status.textContent = message;
}

function pumpAirMessages() {
    if (pumping || transportError) return;
    pumping = true;
    pending = (async () => {
        try {
            while (outbound.length) {
                const response = await send(outbound.shift());
                if (!response?.ok) throw new Error(response?.error || "The page did not accept the stroke.");
            }
        } catch (error) {
            transportError = error;
            outbound = [];
        } finally {
            pumping = false;
        }
    })();
}

function queueAirPoint(point) {
    if (transportError) return;
    const last = outbound[outbound.length - 1];
    if (last?.type === "AIR_PEN_POINTS") last.points.push(point);
    else outbound.push({ type: "AIR_PEN_POINTS", points: [point] });
    pumpAirMessages();
}

function queueAirEnd() {
    if (transportError) return;
    outbound.push({ type: "AIR_PEN_END" });
    pumpAirMessages();
}


function queueAirCursor(point) {
    if (transportError) return;
    cursorVisible = true;
    const last = outbound[outbound.length - 1];
    if (last?.type === "AIR_PEN_CURSOR") last.point = point;
    else outbound.push({ type: "AIR_PEN_CURSOR", point });
    pumpAirMessages();
}

function queueAirHide() {
    if (!cursorVisible || transportError) return;
    cursorVisible = false;
    outbound.push({ type: "AIR_PEN_HIDE" });
    pumpAirMessages();
}


function setLocalClutch(down, fromPage = false) {
    if (!running || activeMode !== "hold" || clutchDown === down) return;
    clutchDown = down;
    holdButton.dataset.held = String(down);
    if (!fromPage) {
        clutchPending = clutchPending
            .then(() => send({ type: "AIR_PEN_CLUTCH", down }))
            .catch(() => {});
    }
}

function tick(token) {
    if (!running || token !== generation) return;
    try {
        if (transportError) throw transportError;
        if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            if (!video.videoWidth || !video.videoHeight) {
                requestAnimationFrame(() => tick(token));
                return;
            }
            const scale = Math.min(1, 640 / video.videoWidth);
            const width = Math.round(video.videoWidth * scale);
            const height = Math.round(video.videoHeight * scale);
            if (frame.width !== width || frame.height !== height ||
                preview.width !== width || preview.height !== height) {
                frame.width = preview.width = width;
                frame.height = preview.height = height;
                document.querySelector(".air-view").style.aspectRatio = frame.width + " / " + frame.height;
            }
            // Show and analyze the same camera frame so the dot cannot trail a newer preview.
            frameContext.drawImage(video, 0, 0, frame.width, frame.height);
            const result = landmarker.detectForVideo(frame, performance.now());
            const hand = result.landmarks[0] || null;
            drawPreview(hand);
            fpsFrames++;
            const now = performance.now();
            if (now - fpsSince >= 750) {
                processedFps = Math.round(fpsFrames * 1000 / (now - fpsSince));
                fpsFrames = 0;
                fpsSince = now;
            }
            const gesture = getGesture(hand, activeMode === "hold" ? clutchDown : null);
            if (gesture?.drawing) {
                drawing = true;
                cursorVisible = true;
                queueAirPoint(gesture);
            } else {
                if (drawing) {
                    drawing = false;
                    queueAirEnd();
                }
                if (gesture) queueAirCursor(gesture);
                else queueAirHide();
            }
            const state = gesture?.drawing ? "Drawing" : hand
                ? activeMode === "hold" ? "Hold Space or the button to draw" : "Pinch to draw"
                : "Show one hand";
            const label = state + " · " + processedFps + " fps";
            if (status.textContent !== label) status.textContent = label;
        }
        if (running && token === generation) requestAnimationFrame(() => tick(token));
    } catch (error) {
        if (token === generation) stopCamera("Air pen stopped: " + error.message);
    }
}


startButton.addEventListener("click", async () => {
    if (running) return;
    transportError = null; outbound = [];
    const token = ++generation;
    running = true;
    showControls();
    status.textContent = "Starting camera…";
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id == null || !/^https?:\/\//.test(tab.url || "")) {
            throw new Error("Open a regular webpage first.");
        }
        if (token !== generation) return;
        tabId = tab.id;
        const cameraStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } }, audio: false });
        if (token !== generation) { cameraStream.getTracks().forEach(track => track.stop()); return; }
        stream = cameraStream;
        video.srcObject = stream;
        await video.play();
        let vision;
        try {
            vision = await import("./vendor/mediapipe/vision_bundle.mjs");
        } catch {
            throw new Error("Run npm install and npm run setup:air, then reload Margin.");
        }
        const base = chrome.runtime.getURL("vendor/mediapipe/");
        const files = await vision.FilesetResolver.forVisionTasks(base + "wasm");
        const tracker = await vision.HandLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: base + "hand_landmarker.task", delegate: "CPU" },
            runningMode: "VIDEO", numHands: 1
        });
        if (token !== generation) { tracker.close(); return; }
        landmarker = tracker;
        const settings = await send({ type: "PEN_SETTINGS", color: document.getElementById("pen-color").value,
            width: Number(document.getElementById("pen-width").value) });
        if (!settings?.ok) throw new Error("Could not set up the pen on this page.");
        const mode = modeSelect.value === "hold" ? "hold" : "pinch";
        const control = await send({ type: "AIR_PEN_MODE", mode });
        if (!control?.ok) throw new Error("Could not set the draw control.");
        activeMode = mode;
        clutchDown = false;
        clutchPending = Promise.resolve();
        fpsFrames = 0;
        fpsSince = performance.now();
        processedFps = 0;
        showControls();
        lastVideoTime = -1;
        status.textContent = "Show one hand to the camera.";
        requestAnimationFrame(() => tick(token));
    } catch (error) {
        if (token === generation) await stopCamera("Could not start: " + error.message);
    }
});

stopButton.addEventListener("click", () => stopCamera());
chrome.tabs.onActivated.addListener(info => {
    if (running && tabId != null && info.tabId !== tabId) stopCamera("Stopped because the tab changed.");
});
window.addEventListener("pagehide", () => {
    stream?.getTracks().forEach(track => track.stop());
    if (landmarker) landmarker.close();
    send({ type: "AIR_PEN_END" }).then(() => send({ type: "AIR_PEN_MODE", mode: "off" })).then(() => send({ type: "AIR_PEN_HIDE" })).catch(() => {});
});

chrome.tabs.onUpdated.addListener((id, change) => {
    if (running && id === tabId && (change.url || change.status === "loading")) {
        stopCamera("Stopped because the source page changed.");
    }
});
chrome.tabs.onRemoved.addListener(id => {
    if (running && id === tabId) stopCamera("Stopped because the source tab closed.");
});
holdButton.addEventListener("pointerdown", event => {
    if (holdButton.disabled || event.button !== 0) return;
    event.preventDefault();
    holdButton.setPointerCapture(event.pointerId);
    setLocalClutch(true);
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    holdButton.addEventListener(type, () => setLocalClutch(false));
}
window.addEventListener("blur", () => setLocalClutch(false));
chrome.runtime.onMessage.addListener((message, sender) => {
    if (message.type === "AIR_HOLD_STATE" && sender.tab?.id === tabId) {
        setLocalClutch(Boolean(message.down), true);
    }
});

window.addEventListener("keydown", event => {
    if (!running || activeMode !== "hold" || event.code !== "Space" ||
        event.target?.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    if (!event.repeat) setLocalClutch(true);
}, true);
window.addEventListener("keyup", event => {
    if (event.code === "Space" && clutchDown && activeMode === "hold") {
        event.preventDefault();
        setLocalClutch(false);
    }
}, true);