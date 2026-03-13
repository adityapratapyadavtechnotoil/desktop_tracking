const logger = require('../logger');

let activeApp = null;
let windowTitle = null;
let lastCapturedData = null;

const browsers = [
    'Google Chrome',
    'chrome',
    'chrome.exe',
    'Microsoft Edge',
    'msedge',
    'msedge.exe',
    'Brave Browser',
    'brave',
    'brave.exe',
    'Mozilla Firefox',
    'firefox',
    'firefox.exe'
];

async function trackActiveApp() {
    try {
        const { activeWindow } = await import('active-win');
        const result = await activeWindow();

        if (result) {
            const appName = result.owner.name;
            const currentTitle = result.title;

            const now = Date.now();

            // Update local state
            activeApp = appName;
            windowTitle = currentTitle;
            lastCapturedData = {
                app: appName,
                windowTitle: currentTitle,
                isBrowser: browsers.includes(appName),
                timestamp: now
            };

            return lastCapturedData;
        }
    } catch (err) {
        logger.error(`Error tracking active app: ${err.message}`);
    }
    return null;
}

function getActiveAppData() {
    return lastCapturedData;
}

module.exports = {
    trackActiveApp,
    getActiveAppData
};
