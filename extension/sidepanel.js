const titleEl = document.getElementById("page-title");
const pageNoteEl = document.getElementById("page-note");
const savePageBtn = document.getElementById("save-page");
const statusEl = document.getElementById("status");
const countEl = document.getElementById("count");
const listEl = document.getElementById("highlight-list");

const drafts = new Map();
let currentTab= null;
let currentUrl = null;
let loadVersion = 0;

function normalizeUrl(rawUrl) {
    const url = new URL(rawUrl);
    url.hash = "";
    return url.href;
}

async function loadNotebook() {
    const version = ++loadVersion;

    const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true
    });

    if (version !== loadVersion) return;

    currentTab = tab || null;
    currentUrl = null;

    if (!tab?.url || !/^https?:\/\//.test(tab.url)) {
        titleEl.textContent = "Open a regular webpage.";
        pageNoteEl.value = "";
        pageNoteEl.disabled = true;
        savePageBtn.disabled = true;
        listEl.replaceChildren();
        countEl.textContent = "0";
        return;
    }

    const url = normalizeUrl(tab.url);

    currentUrl = url;
    titleEl.textContent = tab.title || url;
    pageNoteEl.disabled = false;
    savePageBtn.disabled = false;

    const saved = await chrome.storage.local.get(null);

    if (version !== loadVersion) return;

    const pageKey = `page-note:${url}`;

    pageNoteEl.value = 
        drafts.get(pageKey) ?? saved[pageKey]?.text ?? "";
    statusEl.textContent = "";

    const annotations = Object.entries(saved)
        .filter(([key, value]) =>
            key.startsWith("annotation_") && value.url === url
        )
        .map(([, value]) => value);

    renderHighlights(annotations);
}

function renderHighlights(annotations) {
    listEl.replaceChildren();
    countEl.textContent = String(annotations.length);

    if (annotations.length === 0) {
        listEl.textContent = "Select text on the page to highlight it."
        return;
    }

    for (const annotation of annotations) {
        const card = document.createElement("div");
        card.className = "card";

        const quote = document.createElement("p");
        quote.className = "quote";
        quote.textContent = annotation.text;

        const note = document.createElement("textarea");
        note.placeholder = "Add a note...";
        
        const noteKey = `annotation_${annotation.id}`;

        note.value = drafts.get(noteKey) ?? annotation.note ?? "";

        const actions = document.createElement("div");
        actions.className = "actions";

        const save = document.createElement("button");
        save.textContent ="Save";

        const jump = document.createElement("button");
        jump.textContent = "Jump";

        const remove = document.createElement("button");
        remove.textContent = "Delete";
        remove.className = "delete";

        save.addEventListener("click", async () => {
            const key = `annotation_${annotation.id}`;
            const text = note.value;

            const result = await chrome.storage.local.get(key);
            const latest = result [key];

            if (!latest) return;

            latest.note = text;

            await chrome.storage.local.set({
                [key]: latest
            });

            if (drafts.get(key) === text) {
                drafts.delete(key);
            }

            save.textContent = "Saved";
        });

        note.addEventListener("input", () => {
            drafts.set(noteKey, note.value);
            save.textContent = "Save";
        });

        jump.addEventListener("click", () => {
            if (!currentTab?.id) return;

            chrome.tabs.sendMessage(currentTab.id, {
                type: "JUMP_TO_HIGHLIGHT",
                id: annotation.id
            }).catch(console.error);
        });

        remove.addEventListener("click", async () => {
            await chrome.storage.local.remove(
                `annotation_${annotation.id}`
            );
        });

        actions.append(save, jump, remove);
        card.append(quote, note, actions);
        listEl.appendChild(card);
    }
}

savePageBtn.addEventListener("click", async () => {
    if (!currentUrl) return;

    const key = `page-note:${currentUrl}`;
    const text = pageNoteEl.value;

    await chrome.storage.local.set({
        [key]: {
            text,
            updatedAt:new Date().toISOString()
        }
    });

    if (drafts.get(key) === text) {
        drafts.delete(key);
    }

    statusEl.textContent = "Page note saved.";
});

chrome.tabs.onActivated.addListener(() => {
    loadNotebook().catch(console.error);
});

chrome.tabs.onUpdated.addListener((tabId, changes) => {
    if (tabId !== currentTab?.id) return;

    if (changes.url || changes.status === "complete") {
        loadNotebook().catch(console.error);
    }
});

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !currentUrl) return;

    const listChanged = Object.entries(changes).some(
        ([key, change]) => {
            if (!key.startsWith("annotation_")) return false;

            const added = !change.oldValue && change.newValue;
            const removed = change.oldValue && !change.newValue;

            return Boolean(
                (added && change.newValue.url === currentUrl) ||
                (removed && change.oldValue.url === currentUrl)
            );
        }
    );

    if (listChanged) {
        loadNotebook().catch(console.error);
    }
});

pageNoteEl.addEventListener("input", () => {
    if (!currentUrl) return;

    const key = `page-note:${currentUrl}`;
    const text = pageNoteEl.value;

    drafts.set(key, pageNoteEl.value);
});

loadNotebook().catch(console.error);

const drawButton = document.getElementById("draw-toggle");

drawButton.addEventListener("click", async () => {
    if (currentTab?.id == null) {
        statusEl.textContent = "Open a regular webpage first.";
        return;
    }

    try {
        const response = await chrome.tabs.sendMessage(
            currentTab.id,
            { type: "TOGGLE_DRAWING" }
        );

        if (!response) throw new Error("The webpage did not respond.");

        drawButton.textContent = response.enabled ? "Exit pen mode" : "Enter pen mode";
        statusEl.textContent = response.enabled ? "Pen mode is on." : "Pen mode is off.";
    } catch (error) {
        statusEl.textContent = error.message.includes("Receiving end does not exist")
            ? "Refresh this webpage, then try pen mode again."
            : "Pen error: " + error.message;
        console.error("Could not toggle pen mode:", error);
    }

    if (response.enabled) {
        await updatePenSettings();
    }
});

const penColor = document.getElementById("pen-color");
const penWidth = document.getElementById("pen-width");

async function sendDrawingCommand(message) {
    if (currentTab?.id == null) return;

    try {
        await chrome.tabs.sendMessage(currentTab.id, message);
    } catch (error) {
        statusEl.textContent = "Refresh the webpage and try again.";
        console.error(error);
    }
}

function updatePenSettings() {
    return sendDrawingCommand({
        type: "PEN_SETTINGS",
        color: penColor.value,
        width: Number(penWidth.value)
    });
}

penColor.addEventListener("change", updatePenSettings);
penWidth.addEventListener("change", updatePenSettings);

document.getElementById("undo-drawing").addEventListener("click", () => {
    sendDrawingCommand({ type: "UNDO_DRAWING"});
});

document.getElementById("clear-drawing").addEventListener("click", () => {
    if (confirm("Clear all drawings on this page?")) {
        sendDrawingCommand({type: "CLEAR_DRAWING"});
    }
});