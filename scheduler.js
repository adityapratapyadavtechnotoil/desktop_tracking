const { Notification } = require('electron');
const { captureScreenshot } = require('./screenshot');
const { uploadToCloudinary, initializeCloudinary } = require('./cloudinaryService');
const logger = require('./logger');
const activityTracker = require('./services/activityTracker');
const monitoringWorker = require('./services/monitoringWorker');
const appUsageTracker = require('./services/appUsageTracker');
const browserActivityServer = require('./services/browserActivityServer');
const networkTracker = require('./services/networkTracker');

let monitorInterval = null;
let idleCheckInterval = null;
let monitoringStartTime = 0;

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

    // Continuous idle check (15 minutes auto-break)
    if (idleCheckInterval) clearInterval(idleCheckInterval);
    idleCheckInterval = setInterval(() => {
        const stats = getSessionData ? getSessionData() : { status: 'ACTIVE' };
        const elapsedSinceStart = (Date.now() - monitoringStartTime) / 1000;

        // Skip check if not active or within 30-second grace period after start/resume
        if (stats.status !== 'ACTIVE' || elapsedSinceStart < 30) return;

        if (activityTracker.continuousIdleSeconds >= 600) { // 600 seconds = 10 minutes
            logger.info(`Auto-break triggered: 15 minutes idle (Current: ${activityTracker.continuousIdleSeconds}s)`);

            // Focus and show window reliably
            mainWindow.setAlwaysOnTop(true);
            mainWindow.show();
            mainWindow.restore();
            mainWindow.focus();
            setTimeout(() => mainWindow.setAlwaysOnTop(false), 1000); // Allow it to be covered again after focus

            mainWindow.webContents.send('monitoring-state-auto', 'ON_BREAK');
        }
    }, 1000);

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

        payload = {
            userId: user.id || user._id || user.userId,
            imageUrl: imageUrl || 'N/A', // Backend requires non-empty string
            localImagePath: options.localImagePath || null,
            date: now.toISOString().split('T')[0],
            time: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
            intervalStart: activity.intervalStart,
            intervalEnd: activity.intervalEnd,
            mouseClicks: activity.mouseClicks,
            mouseMovements: activity.mouseMovements,
            keyPresses: activity.keyPresses,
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

        const response = await fetch('https://office-time-tracking-zfzf.vercel.app/api/employee-monitor', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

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
            App: ${payload.activeApp}
            URL: ${payload.browserUrl || 'N/A'}
            Domain: ${payload.domain || 'N/A'}
            WiFi: ${payload.wifi} | Local IP: ${payload.localIp} | Public IP: ${payload.publicIp}
            App Usage (sec):
            ${JSON.stringify(appUsage, null, 2)}
            ====================================
        `);

        return true;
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

module.exports = { startMonitoring, stopMonitoring, isMonitoring, sendMonitoringReport };
