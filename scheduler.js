const { app } = require('electron');
const { captureScreenshot } = require('./screenshot');
const { uploadToCloudinary, initializeCloudinary } = require('./cloudinaryService');
const logger = require('./logger');
const activityTracker = require('./services/activityTracker');
const monitoringWorker = require('./services/monitoringWorker');
const appUsageTracker = require('./services/appUsageTracker');
const browserActivityServer = require('./services/browserActivityServer');
const networkTracker = require('./services/networkTracker');
const deviceService = require('./services/deviceService');
const reportQueue = require('./services/reportQueue');

const CAPTURE_INTERVAL_MS = 5 * 60 * 1000;
const MAX_CAPTURE_LOCK_MS = 2 * 60 * 1000;
const SCREENSHOT_TIMEOUT_MS = 30 * 1000;
const CLOUDINARY_TIMEOUT_MS = 60 * 1000;
const NETWORK_DETAILS_TIMEOUT_MS = 10 * 1000;
const API_REQUEST_TIMEOUT_MS = 30 * 1000;

let monitorInterval = null;
let idleCheckInterval = null;
let monitoringStartTime = 0;
let onUnauthorizedCallback = null;

let isCapturing = false;
let captureStartedAt = 0;
let lastSuccessfulUploadAt = null;
let consecutiveFailures = 0;
let activeCaptureFn = null;
let activeUser = null;

function setUnauthorizedHandler(cb) {
    onUnauthorizedCallback = cb;
}

function formatTime(seconds) {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
}

function withTimeout(promise, ms, label) {
    let timer = null;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        })
    ]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

function emitStatusUpdate(mainWindow, payload) {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('status-update', {
            ...payload,
            lastSuccessfulUploadAt,
            consecutiveFailures
        });
    }
}

function getUploadHealth() {
    return {
        isCapturing,
        captureStartedAt,
        lastSuccessfulUploadAt,
        consecutiveFailures
    };
}

function triggerImmediateCapture() {
    if (!activeCaptureFn || !monitorInterval) return false;
    // Allow immediate recovery if previous capture lock has been stuck past MAX_CAPTURE_LOCK_MS
    if (isCapturing && captureStartedAt && (Date.now() - captureStartedAt) > MAX_CAPTURE_LOCK_MS) {
        logger.warn(`Capture lock stuck for ${Math.round((Date.now() - captureStartedAt) / 1000)}s. Forcing unlock.`);
        isCapturing = false;
        captureStartedAt = 0;
    }
    activeCaptureFn();
    return true;
}

function startMonitoring(mainWindow, user, getSessionData) {
    if (monitorInterval) {
        logger.warn('Monitoring is already running.');
        return;
    }

    if (!user) {
        logger.error('Cannot start monitoring: No user information provided.');
        return;
    }

    activeUser = user;
    consecutiveFailures = 0;

    // Initialize Cloudinary only when monitoring starts
    initializeCloudinary();

    const performCapture = async () => {
        if (isCapturing) {
            const elapsed = captureStartedAt ? Date.now() - captureStartedAt : 0;
            if (elapsed > MAX_CAPTURE_LOCK_MS) {
                logger.warn(`Previous capture stuck for ${Math.round(elapsed / 1000)}s — releasing stale lock.`);
                isCapturing = false;
                captureStartedAt = 0;
            } else {
                logger.warn(`Capture already in progress (${Math.round(elapsed / 1000)}s), skipping.`);
                return;
            }
        }

        isCapturing = true;
        captureStartedAt = Date.now();
        const captureToken = captureStartedAt;

        logger.info('Starting screenshot capture...');
        let filePath = null;
        try {
            filePath = await withTimeout(captureScreenshot(), SCREENSHOT_TIMEOUT_MS, 'Screenshot capture');
            logger.info('Screenshot captured.');
            const userId = user.id || user._id || user.userId;

            try {
                const result = await withTimeout(uploadToCloudinary(filePath, userId), CLOUDINARY_TIMEOUT_MS, 'Cloudinary upload');
                logger.info(`Upload success URL: ${result.secure_url}`);
                const reported = await sendMonitoringReport(mainWindow, user, getSessionData, result.secure_url);

                if (reported) {
                    emitStatusUpdate(mainWindow, {
                        status: 'Success',
                        lastUpload: new Date().toLocaleTimeString(),
                        url: result.secure_url
                    });
                } else {
                    emitStatusUpdate(mainWindow, {
                        status: 'Retry Queued',
                        lastUpload: new Date().toLocaleTimeString(),
                        error: 'Monitoring report API failed'
                    });
                }
            } catch (uploadErr) {
                logger.error(`Cloudinary upload failed: ${uploadErr.message}. Enqueuing for retry.`);
                // Enqueue with local file path
                await sendMonitoringReport(mainWindow, user, getSessionData, 'N/A', null, { localImagePath: filePath });

                emitStatusUpdate(mainWindow, {
                    status: 'Offline (Queued)',
                    lastUpload: new Date().toLocaleTimeString(),
                    error: uploadErr.message
                });
            }
        } catch (err) {
            consecutiveFailures += 1;
            logger.error(`Critical error in scheduler (consecutive failures: ${consecutiveFailures}): ${err.message}`);
            emitStatusUpdate(mainWindow, {
                status: 'Failed',
                lastUpload: new Date().toLocaleTimeString(),
                error: err.message
            });
        } finally {
            // Only release the lock if we still own it (avoids clobbering a newer capture after forced unlock)
            if (captureStartedAt === captureToken) {
                isCapturing = false;
                captureStartedAt = 0;
            }
        }
    };

    activeCaptureFn = performCapture;

    // Run once immediately
    performCapture();

    // Capture every 5 minutes (300,000 ms)
    monitorInterval = setInterval(performCapture, CAPTURE_INTERVAL_MS);
    monitoringStartTime = Date.now();

    if (idleCheckInterval) clearInterval(idleCheckInterval);

    logger.info('Monitoring started (Every 5 minutes).');
}

function stopMonitoring() {
    if (monitorInterval) {
        clearInterval(monitorInterval);
        monitorInterval = null;
        logger.info('Monitoring stopped.');
    }
    if (idleCheckInterval) {
        clearInterval(idleCheckInterval);
        idleCheckInterval = null;
    }
    isCapturing = false;
    captureStartedAt = 0;
    activeCaptureFn = null;
    activeUser = null;
}

function isMonitoring() {
    return monitorInterval !== null;
}

async function sendMonitoringReport(mainWindow, user, getSessionData, imageUrl = null, projects = null, options = {}) {
    if (!user) return false;

    logger.info(`Generating monitoring report${imageUrl ? ' with screenshot' : ' (status change)'}...${projects ? ` (${projects.length} projects)` : ''}`);

    let payload = null;
    try {
        appUsageTracker.flush();
        const activity = activityTracker.flush();
        const rawAppUsage = appUsageTracker.getUsageMap();

        const appUsage = {};
        for (const [appName, ms] of Object.entries(rawAppUsage)) {
            appUsage[appName] = Math.round(ms / 1000); // Convert to seconds
        }

        const stats = getSessionData ? getSessionData() : { sessionSeconds: 0, breakSeconds: 0, status: 'IDLE' };
        const now = new Date();

        const deviceId = await deviceService.getDeviceId();
        let networkDetails = { wifi: 'N/A', localIp: 'N/A', publicIp: 'N/A' };
        try {
            networkDetails = await withTimeout(networkTracker.getNetworkDetails(), NETWORK_DETAILS_TIMEOUT_MS, 'Network details');
        } catch (netErr) {
            logger.warn(`Network details skipped: ${netErr.message}`);
        }

        payload = {
            userId: user.id || user._id || user.userId,
            deviceId,
            imageUrl: imageUrl || 'N/A', // Backend requires non-empty string
            localImagePath: options.localImagePath || null,
            date: now.toISOString().split('T')[0],
            time: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
            intervalStart: activity.intervalStart,
            intervalEnd: activity.intervalEnd,
            mouseClicks: activity.mouseClicks,
            mouseMovements: activity.mouseMovements,
            keyPresses: activity.keyPresses,
            lettersTyped: activity.lettersTyped,
            wordsTyped: activity.wordsTyped,
            typedContent: activity.typedContent,
            activeSeconds: activity.activeSeconds,
            idleSeconds: activity.idleSeconds,
            status: options.isFinal ? 'stop' : (options.breakType || (stats.status === 'AUTO_BREAK' ? 'auto_break' : (stats.status === 'ON_BREAK' ? 'break' : (stats.status || 'ACTIVE')))),
            idleThreshold: options.idleThreshold || null,
            idleTimeAtTrigger: options.idleTimeAtTrigger || null,
            monitoringDone: options.isFinal || false,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            sessionTime: formatTime(stats.sessionSeconds),
            breakTime: formatTime(stats.breakSeconds),
            autoBreakTime: formatTime(stats.autoBreakSeconds || 0),
            meetingTime: formatTime(stats.meetingSeconds || 0),
            appUsage: appUsage,
            projectUpdateRequired: options.projectUpdateRequired || false,
            ...monitoringWorker.getCurrentData(),
            ...networkDetails,
            ...(projects ? { projects } : {})
        };

        // Skip periodic API calls if status is break or meeting
        const isPauseState = ['break', 'auto_break', 'IN_MEETING'].includes(payload.status);
        if (isPauseState && imageUrl) {
            logger.info(`Skipping periodic API call while in ${payload.status} state.`);
            return true;
        }

        const headers = {
            'Content-Type': 'application/json',
            'x-device-id': deviceId,
            'x-tracker-version': app.getVersion()
        };
        if (user && user.token) {
            headers['Cookie'] = `auth_token=${user.token}`;
        }

        const loggableHeaders = { ...headers };
        if (loggableHeaders['Cookie']) loggableHeaders['Cookie'] = '[redacted]';
        logger.info(`Sending employee-monitor report. Outgoing headers: ${JSON.stringify(loggableHeaders)}`);

        const controller = new AbortController();
        const requestTimer = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
        let response;
        try {
            response = await fetch('https://trackeradminweb-psi.vercel.app/api/employee-monitor', {
                method: 'POST',
                headers: headers,
                body: JSON.stringify(payload),
                signal: controller.signal
            });
        } finally {
            clearTimeout(requestTimer);
        }

        if (response.status === 401) {
            let reason = 'token_expired';
            try {
                const errBody = await response.json();
                if (errBody && errBody.code === 'SESSION_TAKEN_OVER') {
                    reason = 'session_taken_over';
                }
            } catch (e) { }
            logger.warn(`Monitor API returned 401 (${reason}).`);
            if (onUnauthorizedCallback && ((user && user.token) || reason === 'session_taken_over')) {
                onUnauthorizedCallback(reason);
            }
            return false;
        }

        if (response.ok) {
            lastSuccessfulUploadAt = new Date().toISOString();
            consecutiveFailures = 0;
            logger.info(`Monitor API success: Status ${payload.status} (lastSuccessfulUploadAt: ${lastSuccessfulUploadAt})`);

            // Reset state trackers only after successful report
            appUsageTracker.reset();
            browserActivityServer.clearActivity();
            monitoringWorker.resetFallbackData();
        } else {
            consecutiveFailures += 1;
            const errorText = await response.text();
            logger.error(`Monitor API failure (consecutive failures: ${consecutiveFailures}): ${response.status} ${errorText}`);
            if (!options.isRetry) await reportQueue.enqueue(payload);
        }

        return response.ok;
    } catch (err) {
        consecutiveFailures += 1;
        logger.error(`Failed to send monitoring report (consecutive failures: ${consecutiveFailures}): ${err.message}`);
        if (payload && !options.isRetry) {
            await reportQueue.enqueue(payload);
        }
        return false;
    }
}

// Queue Processing Timer (Every 5 minutes)
const queueInterval = setInterval(() => {
    reportQueue.processQueue(
        (p) => sendMonitoringReport(null, activeUser || { id: p.userId }, null, p.imageUrl, p.projects, { isRetry: true }),
        uploadToCloudinary
    );
}, CAPTURE_INTERVAL_MS);

module.exports = {
    startMonitoring,
    stopMonitoring,
    isMonitoring,
    sendMonitoringReport,
    setUnauthorizedHandler,
    getUploadHealth,
    triggerImmediateCapture
};
