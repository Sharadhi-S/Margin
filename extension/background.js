chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({
        openPanelOnActionClick: false
    });
});

chrome.action.onClicked.addListener(tab => {
    if (tab.id == null) return;

    chrome.sidePanel.open({ tabId: tab.id})
        .catch(console.error);
});
