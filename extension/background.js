const LOCAL_SERVER_URL = 'http://127.0.0.1:3210/browser-activity';

function sendBrowserActivity(tab) {
    if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
        return;
    }

    const payload = {
        url: tab.url,
        title: tab.title,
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
                console.error('Failed to send browser activity to local server');
            }
        })
        .catch(error => {
            console.warn('Local monitoring server is likely offline or blocked:', error.message);
        });
}

// Detect tab activations
chrome.tabs.onActivated.addListener((activeInfo) => {
    chrome.tabs.get(activeInfo.tabId, (tab) => {
        if (chrome.runtime.lastError) {
            console.error('onActivated: Tab error', chrome.runtime.lastError);
            return;
        }
        console.log('Tab activated:', tab.url);
        sendBrowserActivity(tab);
    });
});

// Detect tab updates (URL/Title changes)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.url) {
        console.log('Tab updated:', tab.url);
        sendBrowserActivity(tab);
    }
});

// Initial check on startup
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs[0]) {
        console.log('Startup tab check:', tabs[0].url);
        sendBrowserActivity(tabs[0]);
    }
});
