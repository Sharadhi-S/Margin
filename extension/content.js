document.addEventListener("mouseup", () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim();

    if (text) {
        console.log("Selected text:", text);
    }
});