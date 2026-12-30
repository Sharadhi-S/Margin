// Copy the runtime into the extension and download the official hand model once.
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = path.join(root, "node_modules", "@mediapipe", "tasks-vision");
const destination = path.join(root, "extension", "vendor", "mediapipe");
const modelUrl = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

(async () => {
    await fs.access(path.join(source, "vision_bundle.mjs"));
    await fs.mkdir(destination, { recursive: true });
    await fs.copyFile(path.join(source, "vision_bundle.mjs"), path.join(destination, "vision_bundle.mjs"));
    await fs.cp(path.join(source, "wasm"), path.join(destination, "wasm"), { recursive: true });
    for (const file of ["LICENSE", "NOTICE"]) {
        await fs.copyFile(path.join(source, file), path.join(destination, file));
    }
    const response = await fetch(modelUrl);
    if (!response.ok) throw new Error("Model download failed: HTTP " + response.status);
    await fs.writeFile(path.join(destination, "hand_landmarker.task"), Buffer.from(await response.arrayBuffer()));
    console.log("Air pen assets are ready. Reload Margin in Chrome.");
})().catch(error => {
    console.error("Air pen setup failed:", error.message);
    process.exitCode = 1;
});
