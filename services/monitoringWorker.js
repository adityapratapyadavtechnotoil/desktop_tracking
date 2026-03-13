const activeAppTracker = require('./activeAppTracker');
const appUsageTracker = require('./appUsageTracker');
const browserActivityServer = require('./browserActivityServer');
const accessibilityUrlReader = require('./accessibilityUrlReader');
const titleParser = require('./titleParser');
const logger = require('../logger');

class MonitoringWorker {
    constructor() {
        this.interval = null;
        this.isMonitoring = false;
        this.lastAccessibilityUrl = null;
        this.lastAccessibilityDomain = null;
        this.lastAccessibilityTimestamp = 0;
        this.MAX_URL_AGE = 15000; // 15 seconds
    }

    async start() {
        if (this.isMonitoring) return;

        this.isMonitoring = true;
        browserActivityServer.start();
        appUsageTracker.reset();

        logger.info('MonitoringWorker: Background tracking started (3s interval)');

        this.interval = setInterval(async () => {
            const appData = await activeAppTracker.trackActiveApp();
            if (appData && appData.app) {
                appUsageTracker.updateUsage(appData.app);

                // Secondary Fallback: Check accessibility if it's a browser and no extension data
                if (appData.isBrowser && !browserActivityServer.getLastActivity()) {
                    const accUrl = await accessibilityUrlReader.getBrowserUrl(appData.app);
                    if (accUrl) {
                        this.lastAccessibilityUrl = accUrl;
                        this.lastAccessibilityDomain = accessibilityUrlReader.getDomainFromUrl(accUrl);
                        this.lastAccessibilityTimestamp = Date.now();
                    }
                }
            }
        }, 3000);
    }

    stop() {
        this.isMonitoring = false;
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
        appUsageTracker.flush();
        browserActivityServer.stop();
        this.resetFallbackData();
        logger.info('MonitoringWorker: Background tracking stopped');
    }

    resetFallbackData() {
        this.lastAccessibilityUrl = null;
        this.lastAccessibilityDomain = null;
        this.lastAccessibilityTimestamp = 0;
    }

    getCurrentData() {
        appUsageTracker.flush();
        const appData = activeAppTracker.getActiveAppData();
        const extensionData = browserActivityServer.getLastActivity();

        let browserUrl = null;
        let domain = null;
        const now = Date.now();

        // Freshness check and browser active check
        if (appData && appData.isBrowser) {
            // URL Detection Priority:
            // 1. Extension (with 15s age check)
            if (extensionData && extensionData.url && (now - extensionData.timestamp <= this.MAX_URL_AGE)) {
                browserUrl = extensionData.url;
                domain = extensionData.domain;
            }
            // 2. Accessibility (with 15s age check)
            else if (this.lastAccessibilityUrl && (now - this.lastAccessibilityTimestamp <= this.MAX_URL_AGE)) {
                browserUrl = this.lastAccessibilityUrl;
                domain = this.lastAccessibilityDomain;
            }
            // 3. Window Title Fallback
            else if (appData.windowTitle) {
                domain = titleParser.getTitleFallback(appData.windowTitle);
                browserUrl = null;
            }
        }

        return {
            activeApp: appData ? appData.app : 'Unknown',
            windowTitle: appData ? appData.windowTitle : 'Unknown',
            browserUrl: browserUrl || 'N/A',
            domain: domain || 'N/A',
            isBrowser: appData ? appData.isBrowser : false
        };
    }
}

module.exports = new MonitoringWorker();
