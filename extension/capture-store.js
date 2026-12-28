// Keep large screenshots in the extension's local IndexedDB.
globalThis.MarginCaptureStore = (() => {
    function open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open("margin-visual-captures", 1);
            request.onupgradeneeded = () => request.result.createObjectStore("captures");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    async function run(mode, action) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction("captures", mode);
            const request = action(transaction.objectStore("captures"));
            transaction.oncomplete = () => { db.close(); resolve(request.result); };
            transaction.onerror = () => { db.close(); reject(transaction.error); };
            transaction.onabort = () => { db.close(); reject(transaction.error || new Error("Storage cancelled.")); };
        });
    }
    return {
        put: (id, value) => run("readwrite", store => store.put(value, id)),
        get: id => run("readonly", store => store.get(id)),
        remove: id => run("readwrite", store => store.delete(id))
    };
})();
