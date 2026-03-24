const { uIOhook } = require('uiohook-napi');
const { systemPreferences } = require('electron');
const logger = require('../logger');

class ActivityTracker {
    constructor() {
        this.mouseClicks = 0;
        this.mouseMovements = 0;
        this.keyPresses = 0;
        this.isRunning = false;

        this.activeSeconds = 0;
        this.idleSeconds = 0;
        this.continuousIdleSeconds = 0;
        this.activityThisSecond = false;
        this.ticker = null;

        this.lastMouseX = -1;
        this.lastMouseY = -1;
        this.MOVE_THRESHOLD = 5; // Reduced from 15 for better accuracy


        // Bind methods
        this.onMouseClick = this.onMouseClick.bind(this);
        this.onMouseMove = this.onMouseMove.bind(this);
        this.tick = this.tick.bind(this);
        this.intervalStart = new Date().toISOString();
    }

    start() {
        if (this.isRunning) {
            logger.info('ActivityTracker: Already running.');
            return;
        }

        try {
            // macOS Specific Safety: Check for Accessibility permissions before starting uIOhook
            if (process.platform === 'darwin') {
                if (!systemPreferences.isTrustedAccessibilityClient(false)) {
                    logger.error('ActivityTracker: Cannot start on macOS without Accessibility permissions. Aborting to prevent crash.');
                    this.isRunning = false;
                    return;
                }
            }

            logger.info('ActivityTracker: Initializing global hooks...');

            uIOhook.removeAllListeners('mousedown');
            uIOhook.removeAllListeners('keydown');
            uIOhook.removeAllListeners('mousemove');

            uIOhook.on('mousedown', (e) => this.onMouseClick());
            uIOhook.on('keydown', (e) => this.onKeyPress());
            uIOhook.on('mousemove', (e) => this.onMouseMove(e));
            uIOhook.on('wheel', (e) => this.onMouseWheel());

            logger.info('ActivityTracker: Starting uIOhook...');

            // On some macOS versions, uIOhook can crash if called too rapidly after stop.
            // Using a very small timeout for safety.
            uIOhook.start();

            this.isRunning = true;
            this.continuousIdleSeconds = 0;
            this.resetCounters();
            this.startTicker();

            logger.info('ActivityTracker: Global hooks and Ticker are ACTIVE.');
        } catch (err) {
            logger.error(`ActivityTracker: Start failure: ${err.message}`);
            this.isRunning = false;
        }
    }

    stop() {
        if (!this.isRunning) return;

        try {
            logger.info('ActivityTracker: Stopping...');
            this.isRunning = false; // Set to false immediately
            this.stopTicker();

            // On some systems uIOhook.stop() can be blocking or crash if called during intensive events.
            // Using a try-catch and ensure we remove listeners.
            uIOhook.stop();
            uIOhook.removeAllListeners();
            logger.info('ActivityTracker: Stopped.');
        } catch (err) {
            logger.error(`ActivityTracker: Stop failure: ${err.message}`);
        }
    }

    startTicker() {
        this.stopTicker();
        this.ticker = setInterval(this.tick, 1000);
    }

    stopTicker() {
        if (this.ticker) {
            clearInterval(this.ticker);
            this.ticker = null;
        }
    }

    tick() {
        if (this.activityThisSecond) {
            this.activeSeconds++;
            this.continuousIdleSeconds = 0;
        } else {
            this.idleSeconds++;
            this.continuousIdleSeconds++;
        }
        this.activityThisSecond = false; // Reset for next second
    }

    resetContinuousIdle() {
        this.continuousIdleSeconds = 0;
    }

    onMouseClick() {
        this.mouseClicks++;
        this.activityThisSecond = true;
        this.continuousIdleSeconds = 0;
    }

    onMouseWheel() {
        // Increment movements as a proxy or just mark activity
        this.mouseMovements++;
        this.activityThisSecond = true;
        this.continuousIdleSeconds = 0;
    }


    onMouseMove(e) {
        // e might be undefined or not have x/y depending on how uiohook emits it
        if (e && typeof e.x === 'number' && typeof e.y === 'number') {
            const dx = Math.abs(e.x - this.lastMouseX);
            const dy = Math.abs(e.y - this.lastMouseY);

            if (dx < this.MOVE_THRESHOLD && dy < this.MOVE_THRESHOLD) {
                return; // Ignore small movements
            }

            this.lastMouseX = e.x;
            this.lastMouseY = e.y;
        }

        this.mouseMovements++;
        this.activityThisSecond = true;
        this.continuousIdleSeconds = 0;
    }

    onKeyPress() {
        this.keyPresses++;
        this.activityThisSecond = true;
        this.continuousIdleSeconds = 0;
    }

    flush() {
        const report = {
            mouseClicks: this.mouseClicks,
            mouseMovements: this.mouseMovements,
            keyPresses: this.keyPresses,
            activeSeconds: this.activeSeconds,
            idleSeconds: this.idleSeconds,
            isRunning: this.isRunning,
            intervalStart: this.intervalStart,
            intervalEnd: new Date().toISOString()
        };

        this.resetCounters();
        return report;
    }

    resetCounters() {
        this.mouseClicks = 0;
        this.mouseMovements = 0;
        this.keyPresses = 0;
        this.activeSeconds = 0;
        this.idleSeconds = 0;
        this.activityThisSecond = false;
        this.intervalStart = new Date().toISOString();
    }
}

module.exports = new ActivityTracker();
