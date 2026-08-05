const logger = require('../logger');

let lastCapturedData = null;
let eventData = null; // Store data from Swift observer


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
        // macOS handles app tracking natively via Swift observer, bypass active-win
        if (process.platform === 'darwin') {
            const appName = eventData ? eventData.app : 'Unknown';
            lastCapturedData = {
                app: appName,
                windowTitle: 'Unknown',
                isBrowser: browsers.includes(appName),
                timestamp: Date.now()
            };
            return lastCapturedData;
        }

        let activeWindowModule;
        try {
            activeWindowModule = await import('active-win');
        } catch (importErr) {
            const errorMsg = importErr.message || '';
            if (errorMsg.includes('Module did not self-register') || errorMsg.includes('was compiled against a different Node.js version')) {
                logger.error(`CRITICAL: 'active-win' native module failed to load. This is usually due to an architecture mismatch (e.g., trying to run Intel x64 binaries on Apple Silicon arm64). Please rebuild the app on the target macOS machine using 'npm install' and 'npm run dist:mac' to ensure native modules match the OS architecture.`);
            } else {
                logger.error('Failed to import active-win:', importErr);
            }
            return null;
        }

        const { activeWindow } = activeWindowModule;
        const result = await activeWindow();

        if (result) {
            const appName = eventData ? eventData.app : (result.owner ? result.owner.name : 'Unknown');
            const currentTitle = result.title || 'Unknown';

            const now = Date.now();

            // Update local state
            lastCapturedData = {
                app: appName,
                windowTitle: currentTitle,
                isBrowser: browsers.includes(appName),
                timestamp: now
            };

            return lastCapturedData;
        }
    } catch (err) {
        logger.error(`Error tracking active app: ${err.message}`, err);
    }
    return null;
}

function setEventData(data) {
    if (data && data.app) {
        eventData = data;
        // Also update lastCapturedData immediately so analytics are current
        if (lastCapturedData) {
            lastCapturedData.app = data.app;
            lastCapturedData.isBrowser = browsers.includes(data.app);
        }
    }
}


function getActiveAppData() {
    return lastCapturedData;
}

module.exports = {
    trackActiveApp,
    getActiveAppData,
    setEventData
};
