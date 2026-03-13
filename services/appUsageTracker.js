const logger = require('../logger');

class AppUsageTracker {
    constructor() {
        this.appUsageMap = {};
        this.currentApp = null;
        this.appStartTime = null;
    }

    /**
     * Updates the usage for the current application.
     * @param {string} appName - The name of the currently active application.
     */
    updateUsage(appName) {
        const now = Date.now();

        if (this.currentApp === null) {
            this.currentApp = appName;
            this.appStartTime = now;
            return;
        }

        if (this.currentApp !== appName) {
            // App changed, finalize duration for previous app
            const duration = now - this.appStartTime;
            this.appUsageMap[this.currentApp] = (this.appUsageMap[this.currentApp] || 0) + duration;

            // Start tracking new app
            this.currentApp = appName;
            this.appStartTime = now;
            logger.info(`App change detected: ${this.currentApp}`);
        }
    }

    /**
     * Finalizes the current app's duration. 
     * Should be called when a monitoring session is paused or before a scheduler cycle.
     */
    flush() {
        if (this.currentApp && this.appStartTime) {
            const now = Date.now();
            const duration = now - this.appStartTime;
            this.appUsageMap[this.currentApp] = (this.appUsageMap[this.currentApp] || 0) + duration;
            this.appStartTime = now;
        }
    }

    /**
     * Returns the current usage map and clears it for the next interval.
     */
    getUsageMap() {
        return { ...this.appUsageMap };
    }

    /**
     * Resets the usage tracking.
     */
    reset() {
        this.appUsageMap = {};
        this.currentApp = null;
        this.appStartTime = null;
    }
}

module.exports = new AppUsageTracker();
