const LOCAL_SERVER_URL = 'http://localhost:3210/browser-activity';

function sendBrowserActivity(tab) {
    if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
        return;
    }

    try {
        const urlObj = new URL(tab.url);
        const payload = {
            url: tab.url,
            title: tab.title,
            domain: urlObj.hostname,
            timestamp: Date.now()
        };

        fetch(LOCAL_SERVER_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        })
            .then(response => {
                if (!response.ok) {
                    console.error('Failed to send browser activity');
                }
            })
            .catch(error => {
                console.warn('Local monitoring server is offline:', error.message);
            });
    } catch (e) {
        console.error('Invalid URL:', tab.url);
    }
}

// Detect tab activations
chrome.tabs.onActivated.addListener((activeInfo) => {
    chrome.tabs.get(activeInfo.tabId, (tab) => {
        if (chrome.runtime.lastError) return;
        sendBrowserActivity(tab);
    });
});

// Detect tab updates (URL/Title changes)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.url) {
        sendBrowserActivity(tab);
    }
});

// Initial check on startup
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs[0]) {
        sendBrowserActivity(tabs[0]);
    }
});
