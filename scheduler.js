const { app, Notification } = require('electron');
const { captureScreenshot } = require('./screenshot');
const { uploadToCloudinary, initializeCloudinary } = require('./cloudinaryService');
const logger = require('./logger');
const activityTracker = require('./services/activityTracker');
const monitoringWorker = require('./services/monitoringWorker');
const appUsageTracker = require('./services/appUsageTracker');
const browserActivityServer = require('./services/browserActivityServer');
const networkTracker = require('./services/networkTracker');
const deviceService = require('./services/deviceService');

let monitorInterval = null;
let idleCheckInterval = null;
let monitoringStartTime = 0;
let onUnauthorizedCallback = null;

function setUnauthorizedHandler(cb) {
    onUnauthorizedCallback = cb;
}

function formatTime(seconds) {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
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

    // Initialize Cloudinary only when monitoring starts
    initializeCloudinary();

    let isCapturing = false;
    const performCapture = async () => {
        if (isCapturing) {
            logger.warn('Capture already in progress, skipping.');
            return;
        }
        isCapturing = true;

        logger.info('Starting screenshot capture...');
        let filePath = null;
        try {
            filePath = await captureScreenshot();
            logger.info('Screenshot captured.');
            const userId = user.id || user._id || user.userId;

            try {
                const result = await uploadToCloudinary(filePath, userId);
                logger.info(`Upload success URL: ${result.secure_url}`);
                await sendMonitoringReport(mainWindow, user, getSessionData, result.secure_url);

                mainWindow.webContents.send('status-update', {
                    status: 'Success',
                    lastUpload: new Date().toLocaleTimeString(),
                    url: result.secure_url
                });
            } catch (uploadErr) {
                logger.error(`Cloudinary upload failed: ${uploadErr.message}. Enqueuing for retry.`);
                // Enqueue with local file path
                await sendMonitoringReport(mainWindow, user, getSessionData, 'N/A', null, { localImagePath: filePath });

                mainWindow.webContents.send('status-update', {
                    status: 'Offline (Queued)',
                    lastUpload: new Date().toLocaleTimeString()
                });
            }
        } catch (err) {
            logger.error(`Critical error in scheduler: ${err.message}`);
            mainWindow.webContents.send('status-update', {
                status: 'Failed',
                lastUpload: new Date().toLocaleTimeString(),
                error: err.message
            });
        } finally {
            isCapturing = false;
        }
    };

    // Run once immediately
    performCapture();

    // Capture every 5 minutes (300,000 ms)
    monitorInterval = setInterval(performCapture, 5 * 60 * 1000);
    monitoringStartTime = Date.now();

    // Continuous idle check (15 minutes auto-break) removed manually as per request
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
}

function isMonitoring() {
    return monitorInterval !== null;
}

const reportQueue = require('./services/reportQueue');

async function sendMonitoringReport(mainWindow, user, getSessionData, imageUrl = null, projects = null, options = {}) {
    if (!user) return false;

    logger.info(`Generating monitoring report${imageUrl ? ' with screenshot' : ' (status change)'}...${projects ? ` (${projects.length} projects)` : ''}`);

    let payload = null;
    try {
        appUsageTracker.flush();
        const activity = activityTracker.flush();
        const rawAppUsage = appUsageTracker.getUsageMap();

        const appUsage = {};
        for (const [app, ms] of Object.entries(rawAppUsage)) {
            appUsage[app] = Math.round(ms / 1000); // Convert to seconds
        }

        const stats = getSessionData ? getSessionData() : { sessionSeconds: 0, breakSeconds: 0, status: 'IDLE' };
        const now = new Date();

        const deviceId = await deviceService.getDeviceId();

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
            ...(await networkTracker.getNetworkDetails()),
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

        const response = await fetch('https://trackeradminweb-psi.vercel.app/api/employee-monitor', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        });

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
            logger.info(`Monitor API success: Status ${payload.status}`);

            // Reset state trackers only after successful report
            appUsageTracker.reset();
            browserActivityServer.clearActivity();
            monitoringWorker.resetFallbackData();
        } else {
            const errorText = await response.text();
            logger.error(`Monitor API failure: ${response.status} ${errorText}`);
            if (!options.isRetry) await reportQueue.enqueue(payload);
        }

        // Console report for verification
        console.log(`
            ===== Enhanced Activity Report =====
            Status: ${payload.status}
            Active: ${payload.activeSeconds}s | Idle: ${payload.idleSeconds}s
            Letters: ${payload.lettersTyped} | Words: ${payload.wordsTyped}
            Content: ${payload.typedContent || 'None'}
            App: ${payload.activeApp}
            URL: ${payload.browserUrl || 'N/A'}
            Domain: ${payload.domain || 'N/A'}
            WiFi: ${payload.wifi} | Local IP: ${payload.localIp} | Public IP: ${payload.publicIp}
            App Usage (sec):
            ${JSON.stringify(appUsage, null, 2)}
            ====================================
        `);

        return response.ok;
    } catch (err) {
        logger.error(`Failed to send monitoring report: ${err.message}`);
        if (payload && !options.isRetry) {
            await reportQueue.enqueue(payload);
        }
        return false;
    }
}

// Queue Processing Timer (Every 5 minutes)
const queueInterval = setInterval(() => {
    reportQueue.processQueue(
        (p) => sendMonitoringReport(null, { id: p.userId }, null, p.imageUrl, p.projects, { isRetry: true }),
        uploadToCloudinary
    );
}, 5 * 60 * 1000);

module.exports = { startMonitoring, stopMonitoring, isMonitoring, sendMonitoringReport, setUnauthorizedHandler };
