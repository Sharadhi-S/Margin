document.addEventListener("mouseup", () => {
    const selection = window.getSelection();
    
    if (!selection || selection.isCollapsed) {
        return;
    }

    const range = selection.getRangeAt(0);
    const highlight = document.createElement("mark");

    highlight.style.backgroundColor = "#ffe082";

    try {
        range.surroundContents(highlight);
        selection.removeAllRanges();
    } catch (error) {
        console.warn("Please select text within one element.", error);
    }
});