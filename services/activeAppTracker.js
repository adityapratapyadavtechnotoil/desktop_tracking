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
            const appName = result.owner ? result.owner.name : 'Unknown';
            const currentTitle = result.title || 'Unknown';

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
        logger.error(`Error tracking active app: ${err.message}`, err);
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
