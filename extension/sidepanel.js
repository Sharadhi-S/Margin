document.getElementById("save").addEventListener("click", async () => {
    const note = document.getElementById("note").value.trim();
    if (!note) return;

    await chrome.storage.local.set({ draftNote: note});
    document.getElementById("status").textContent = "Note saved";
});

chrome.storage.local.get("draftNote").then(({ draftNote }) => {
    document.getElementById("note").value = draftNote || "";
});