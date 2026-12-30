let filtered = null;
let accepted = null;
let cursor = null;
let penDown = false;
let missingFrames = 0;
let lastTime = null;

const clamp = value => Math.max(0, Math.min(1, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function getGesture(landmarks, drawingOverride = null) {
    if (!landmarks?.[8] || !landmarks[4] || !landmarks[0] || !landmarks[9]) {
        missingFrames++;
        if (drawingOverride === null && penDown && cursor && missingFrames <= 1) {
            return { ...cursor, drawing: true };
        }
        filtered = accepted = cursor = lastTime = null;
        penDown = false;
        return null;
    }

    missingFrames = 0;
    const now = performance.now();
    const index = landmarks[8];
    const raw = { x: clamp(1 - index.x), y: clamp(index.y) };
    const palm = Math.max(distance(landmarks[0], landmarks[9]), 0.001);
    const pinch = distance(index, landmarks[4]) / palm;
    penDown = typeof drawingOverride === "boolean"
        ? drawingOverride
        : penDown ? pinch < 0.45 : pinch < 0.35;

    if (!filtered) {
        filtered = { ...raw };
        accepted = { ...raw };
        cursor = { ...raw };
    } else {
        const dt = Math.max(1, Math.min(100, now - lastTime));
        const speed = distance(filtered, raw) / dt;
        const tau = speed > 0.0009 ? 18 : 45;
        const alpha = 1 - Math.exp(-dt / tau);
        filtered = {
            x: filtered.x + alpha * (raw.x - filtered.x),
            y: filtered.y + alpha * (raw.y - filtered.y)
        };

        // Accumulate small movements until they exceed the noise threshold.
        const deadZone = Math.max(0.001, Math.min(0.004, palm * 0.015));
        if (distance(filtered, accepted) >= deadZone) {
            const gain = penDown ? 0.8 : 1;
            cursor = {
                x: clamp(cursor.x + (filtered.x - accepted.x) * gain),
                y: clamp(cursor.y + (filtered.y - accepted.y) * gain)
            };
            accepted = { ...filtered };
        }
    }
    lastTime = now;
    return { ...cursor, drawing: penDown };
}
