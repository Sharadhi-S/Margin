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
    syncPenButton();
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
    renderSnips(saved, url);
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
            await chrome.storage.local.remove([ "annotation_" + annotation.id, "snip_auto_" + annotation.id ]);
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
    const tabId = currentTab?.id;
    if (tabId == null) return;

    drawButton.disabled = true;

    try {
        const settings = await chrome.tabs.sendMessage(tabId, {
            type: "PEN_SETTINGS",
            color: penColor.value,
            width: Number(penWidth.value)
        });

        if (!settings?.ok) {
            throw new Error("Could not update pen settings.");
        }

        const response = await chrome.tabs.sendMessage(tabId, {
            type: "TOGGLE_DRAWING"
        });

        if (!response) {
            throw new Error("The webpage did not respond.");
        }

        updatePenButton(response.enabled);
        statusEl.textContent = response.enabled
            ? "Pen mode is on."
            : "Pen mode is off.";
    } catch (error) {
        statusEl.textContent = "Pen error: " + error.message;
    } finally {
        drawButton.disabled = false;
    }
});

const penColor = document.getElementById("pen-color");
const penWidth = document.getElementById("pen-width");

async function sendDrawingCommand(message) {
    if (currentTab?.id == null) return;

    const response = await chrome.tabs.sendMessage(
        currentTab.id,
        message
    );

    if (!response?.ok) {
        throw new Error(response?.error || "Drawing command failed.");
    }
}

function updatePenSettings() {
    return sendDrawingCommand({
        type: "PEN_SETTINGS",
        color: penColor.value,
        width: Number(penWidth.value)
    });
}

function applySettings() {
    updatePenSettings().catch(error => {
        statusEl.textContent = "Pen settings: " + error.message;
    });
}

penColor.addEventListener("input", applySettings);
penColor.addEventListener("change", applySettings);
penWidth.addEventListener("change", applySettings);

document.getElementById("undo-drawing").addEventListener("click", () => {
    sendDrawingCommand({ type: "UNDO_DRAWING"});
});

document.getElementById("clear-drawing").addEventListener("click", () => {
    if (confirm("Clear all drawings on this page?")) {
        sendDrawingCommand({type: "CLEAR_DRAWING"});
    }
});

document.getElementById("start-snip")
    .addEventListener("click", async () => {
        if (currentTab?.id == null) return;

        try {
            await chrome.tabs.sendMessage(currentTab.id, {
                type: "START_SNIP"
            });
        } catch (error) {
            statusEl.textContent = "Refresh the webpage and try again.";
        }
    });

async function saveSnip(message, tab, annotationId = null) {
    if (!tab?.id || tab.id !== currentTab?.id) {
        throw new Error("The active tab changed");
    }

    const [active] = await chrome.tabs.query({
        active: true, 
        windowId: tab.windowId
    });

    if (active?.id !== tab.id) {
        throw new Error("The active tab changed.");
    }

    const screenshot = await chrome.tabs.captureVisibleTab(
        tab.windowId,
        { format: "png" }
    );

    const [stillActive] = await chrome.tabs.query({
        active: true,
        windowId: tab.windowId
    });

    if (stillActive?.id !== tab.id || stillActive.url !== tab.url) {
        throw new Error("The page changed during capture.");
    }

    const image = new Image();
    image.src = screenshot;
    await image.decode();

    const scaleX = image.width / message.viewportWidth;
    const scaleY = image.height /message.viewportHeight;
    let rect = message.rect;
    if (annotationId) {
        // Include the surrounding page when saving a written annotation.
        const width = Math.min(message.viewportWidth, Math.max(560, rect.width + 80));
        const height = Math.min(message.viewportHeight, Math.max(220, rect.height + 120));
        rect = {
            x: Math.max(0, Math.min(message.viewportWidth - width, rect.x + rect.width / 2 - width / 2)),
            y: Math.max(0, Math.min(message.viewportHeight - height, rect.y + rect.height / 2 - height / 2)),
            width, height
        };
    }

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(rect.width * scaleX);
    canvas.height = Math.round(rect.height * scaleY);

    const ctx = canvas.getContext("2d");

    ctx.drawImage(
        image,
        rect.x * scaleX,
        rect.y * scaleY,
        rect.width * scaleX,
        rect.height * scaleY,
        0,
        0,
        canvas.width,
        canvas.height
    );

    const snip = {
        id: annotationId ? "auto_" + annotationId : crypto.randomUUID(),
        url: normalizeUrl(tab.url),
        image: canvas.toDataURL("image/png"),
        createdAt: new Date().toISOString()
    };

    await chrome.storage.local.set({
        [`snip_${snip.id}`]: snip
    });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type !== "SAVE_SNIP") return;

    saveSnip(message, sender.tab)
        .then(() => sendResponse({ ok: true}))
        .catch(error => {
            statusEl.textContent = error.message;
            sendResponse({ ok: false, error: error.message});
        });

    return true;
});

function renderSnips(saved, url) {
    const list = document.getElementById("snip-list");
    list.replaceChildren();

    for (const [key, snip] of Object.entries(saved)) {
        if (!key.startsWith("snip_") || snip.url !== url) continue;

        const card = document.createElement("div");
        card.className = "card";

        const image = document.createElement("img");
        image.src = snip.image;
        image.alt = "Saved webpage snip";
        image.style.width = "100%";

        const remove = document.createElement("button");
            remove.textContent = "Delete";

            remove.addEventListener("click", async () => {
                if (confirm("Delete this snip?")) {
                    await chrome.storage.local.remove(key);
                }
            });

            card.append(image, remove);
            list.appendChild(card);
    }
}

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !currentUrl) return;

    if (Object.keys(changes).some(key => key.startsWith("snip_"))) {
        loadNotebook().catch(console.error);
    }
});
function updatePenButton(enabled) {
    drawButton.textContent = enabled ? "Pen ON" : "Pen OFF";
    drawButton.setAttribute("aria-pressed", String(enabled));
}

async function syncPenButton() {
    const tabId = currentTab?.id;
    updatePenButton(false);
    if (tabId == null || !/^https?:\/\//.test(currentTab.url || "")) return;

    try {
        const state = await chrome.tabs.sendMessage(tabId, { type: "GET_PEN_STATE" });
        if (currentTab?.id === tabId) updatePenButton(Boolean(state?.enabled));
    } catch {
        // The tab may not have Margin's content script yet.
    }
}

chrome.runtime.onMessage.addListener((message, sender) => {
    if (message.type === "PEN_STATE_CHANGED" && sender.tab?.id === currentTab?.id) {
        updatePenButton(Boolean(message.enabled));
    }
});

document.getElementById("export-notebook").addEventListener("click", async event => {
    const tab = currentTab;
    const page = currentUrl;
    const button = event.currentTarget;
    if (tab?.id == null || !page) return;
    button.disabled = true;
    try {
        const saved = await chrome.storage.local.get(null);
        const updates = {};
        for (const [key, item] of Object.entries(saved)) {
            if (key.startsWith("annotation_") && item?.url === page && drafts.has(key)) {
                updates[key] = { ...item, note: drafts.get(key) };
            }
        }
        const pageKey = "page-note:" + page;
        if (drafts.has(pageKey)) updates[pageKey] = { text: drafts.get(pageKey) };
        if (Object.keys(updates).length) {
            await chrome.storage.local.set(updates);
            for (const [key, value] of Object.entries(updates)) {
                const text = key === pageKey ? value.text : value.note;
                if (drafts.get(key) === text) drafts.delete(key);
            }
        }
        const annotations = Object.entries(saved)
            .filter(([key, item]) => key.startsWith("annotation_") && item?.url === page)
            .map(([key, item]) => updates[key] || item);
        const pageNote = (updates[pageKey] || saved[pageKey])?.text || "";
        const id = await captureNotebook(tab, page, annotations, pageNote, text => { statusEl.textContent = text; });
        const url = new URL(chrome.runtime.getURL("export.html"));
        url.searchParams.set("capture", id);
        await chrome.tabs.create({ url: url.href });
        statusEl.textContent = "Visual notebook ready.";
    } catch (error) {
        statusEl.textContent = "Export failed: " + error.message +
            " If Chrome denied capture, click the Margin toolbar icon on the source page and try again.";
    } finally {
        button.disabled = false;
    }
});

// Export the screenshots already saved for this page, without scrolling or recapturing it.
document.getElementById("export-snips").addEventListener("click", async event => {
    const page = currentUrl;
    const button = event.currentTarget;
    if (!page) {
        statusEl.textContent = "Open a web page first.";
        return;
    }
    button.disabled = true;
    try {
        const saved = await chrome.storage.local.get(null);
        const snips = Object.entries(saved)
            .filter(([key, snip]) => key.startsWith("snip_") && snip?.url === page && snip.image)
            .map(([, snip]) => snip)
            .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
        if (!snips.length) {
            statusEl.textContent = "No saved snips on this page. Capture an area first.";
            return;
        }

        const pages = snips.map(snip => {
            const match = /^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/.exec(snip.image);
            if (!match) throw new Error("A saved snip has an unsupported image format.");
            const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0));
            return new Blob([bytes], { type: match[1] });
        });
        const id = crypto.randomUUID();
        await MarginCaptureStore.put(id, {
            kind: "snips",
            url: page,
            title: "Margin snips",
            pages,
            createdAt: new Date().toISOString()
        });
        const url = new URL(chrome.runtime.getURL("export.html"));
        url.searchParams.set("capture", id);
        await chrome.tabs.create({ url: url.href });
        statusEl.textContent = "Snips export ready.";
    } catch (error) {
        statusEl.textContent = "Snips export failed: " + error.message;
    } finally {
        button.disabled = false;
    }
});
