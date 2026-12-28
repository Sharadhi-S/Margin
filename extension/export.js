const pageUrl = new URLSearchParams(location.search).get("page");

async function loadExport() {
    if (!pageUrl) return;

    const saved = await chrome.storage.local.get(null);

    const source = document.getElementById("source");
    const url = new URL(pageUrl);

    if (url.protocol === "https:" || url.protocol === "http:") {
        source.textContent = pageUrl;
        source.href = url.href;
    }
    
    document.getElementById("page-note").textContent = 
        saved[`page-note:${pageUrl}`]?.text || "No page notes.";
    
        const highlights = document.getElementById("highlights");
        const snips = document.getElementById("snips");

        for (const [key, item] of Object.entries(saved)) {
            if (key.startsWith("annotation_") && item.url === pageUrl) {
                const card = document.createElement("section");
                const quote = document.createElement("blockquote");
                const note = document.createElement("p");

                quote.textContent = item.text;
                note.textContent = item.note || "";

                card.append(quote, note);
                highlights.appendChild(card);
            }

            if (key.startsWith("snip_") && item.url === pageUrl) {
                const image = document.createElement("img");

                image.src = item.image;
                image.alt = "Saved snip";

                snips.appendChild(image);
            }
        }
}

document.getElementById("print")
    .addEventListener("click", async () => {
        await Promise.all(
            Array.from(document.images, image =>
                image.decode().catch(() => {})
            )
        );

        window.print();
    });

loadExport().catch(console.error);