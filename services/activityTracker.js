const { uIOhook } = require('uiohook-napi');
const logger = require('../logger');
const { systemPreferences } = require('electron');

const KEYCODE_MAP = {
    2: '1', 3: '2', 4: '3', 5: '4', 6: '5', 7: '6', 8: '7', 9: '8', 10: '9', 11: '0',
    12: '-', 13: '=', 16: 'q', 17: 'w', 18: 'e', 19: 'r', 20: 't', 21: 'y', 22: 'u', 23: 'i', 24: 'o', 25: 'p',
    26: '[', 27: ']', 30: 'a', 31: 's', 32: 'd', 33: 'f', 34: 'g', 35: 'h', 36: 'j', 37: 'k', 38: 'l',
    39: ';', 40: "'", 41: '`', 43: '\\', 44: 'z', 45: 'x', 46: 'c', 47: 'v', 48: 'b', 49: 'n', 50: 'm',
    51: ',', 52: '.', 53: '/', 57: ' '
};

const SHIFT_MAP = {
    2: '!', 3: '@', 4: '#', 5: '$', 6: '%', 7: '^', 8: '&', 9: '*', 10: '(', 11: ')',
    12: '_', 13: '+', 16: 'Q', 17: 'W', 18: 'E', 19: 'R', 20: 'T', 21: 'Y', 22: 'U', 23: 'I', 24: 'O', 25: 'P',
    26: '{', 27: '}', 30: 'A', 31: 'S', 32: 'D', 33: 'F', 34: 'G', 35: 'H', 36: 'J', 37: 'K', 38: 'L',
    39: ':', 40: '"', 41: '~', 43: '|', 44: 'Z', 45: 'X', 46: 'C', 47: 'V', 48: 'B', 49: 'N', 50: 'M',
    51: '<', 52: '>', 53: '?'
};

class ActivityTracker {
    constructor() {
        this.mouseClicks = 0;
        this.mouseMovements = 0;
        this.keyPresses = 0;
        this.lettersTyped = 0;
        this.wordsTyped = 0;
        this.typedContent = '';
        this.inWord = false;
        this.shiftPressed = false;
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
            uIOhook.on('keydown', (e) => this.onKeyPress(e));
            uIOhook.on('keyup', (e) => this.onKeyUp(e));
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

    onKeyPress(e) {
        this.keyPresses++;
        this.activityThisSecond = true;
        this.continuousIdleSeconds = 0;

        if (e && e.keycode) {
            const key = e.keycode;

            // Handle Shift state
            if (key === 42 || key === 54) {
                this.shiftPressed = true;
                return;
            }

            const char = this.shiftPressed ? SHIFT_MAP[key] : KEYCODE_MAP[key];
            if (char) console.log(`Captured Key: [${char}]`);

            // Handle special keys
            if (key === 28) { // Enter
                this.typedContent += '\n';
                if (this.inWord) {
                    this.wordsTyped++;
                    this.inWord = false;
                }
                return;
            }

            if (key === 14) { // Backspace
                this.typedContent = this.typedContent.slice(0, -1);
                return;
            }

            if (char) {
                this.typedContent += char;

                const isSeparator = [57, 15, 51, 52, 53, 39, 40].includes(key); // Space, Tab, Comma, Period, Slash, Semicolon, Quote

                // Heuristic for letters/alphanumeric
                const isAlphanumeric = (key >= 2 && key <= 11) || // 1-0
                                      (key >= 16 && key <= 25) || // Q-P
                                      (key >= 30 && key <= 38) || // A-L
                                      (key >= 44 && key <= 50);   // Z-M

                if (isAlphanumeric) {
                    this.lettersTyped++;
                    this.inWord = true;
                } else if (isSeparator) {
                    if (this.inWord) {
                        this.wordsTyped++;
                        this.inWord = false;
                    }
                }
            }
        }
    }

    onKeyUp(e) {
        if (e && (e.keycode === 42 || e.keycode === 54)) {
            this.shiftPressed = false;
        }
    }

    flush() {
        // If still in word when flushing, count it as a word
        if (this.inWord) {
            this.wordsTyped++;
            this.inWord = false;
        }

        const report = {
            mouseClicks: this.mouseClicks,
            mouseMovements: this.mouseMovements,
            keyPresses: this.keyPresses,
            lettersTyped: this.lettersTyped,
            wordsTyped: this.wordsTyped,
            typedContent: this.typedContent,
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
        this.lettersTyped = 0;
        this.wordsTyped = 0;
        this.typedContent = '';
        this.inWord = false;
        this.shiftPressed = false;
        this.activeSeconds = 0;
        this.idleSeconds = 0;
        this.activityThisSecond = false;
        this.intervalStart = new Date().toISOString();
    }
}

module.exports = new ActivityTracker();
