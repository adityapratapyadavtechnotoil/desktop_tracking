const { app, BrowserWindow, Tray, Menu, ipcMain, shell, powerMonitor, safeStorage, Notification, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// We require these but don't initialize until ready
const logger = require('./logger');
const scheduler = require('./scheduler');
const activityTracker = require('./services/activityTracker');
const monitoringWorker = require('./services/monitoringWorker');
const sessionManager = require('./services/sessionManager');
const macPermissionGuard = require('./services/macOSPermissionGuard');
const deviceService = require('./services/deviceService');
const reportQueue = require('./services/reportQueue');


let mainWindow;
let tray;
let isQuitting = false;
let currentUser = null;
let sessionSaveInterval = null;
let lastMidnightStopDate = null;
let autoBreakRecordedAt = null;
let autoBreakReminderSent = false;
let autoBreakReminderTimeout = null;
let sessionHeartbeatInterval = null;

scheduler.setUnauthorizedHandler((reason) => {
    forceLocalLogout(reason);
});

if (process.platform === 'win32') {
    app.setAppUserModelId('com.electron.trackdesk');
}

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    console.log('Another instance is already running. Focusing that instance and exiting...');
    app.quit();
    process.exit(0);
}

app.on('before-quit', () => {
    isQuitting = true;
    if (tray) {
        tray.destroy();
        tray = null;
    }

    // Stop all background activities to ensure clean exit
    try {
        if (scheduler && typeof scheduler.stopMonitoring === 'function') scheduler.stopMonitoring();
        if (activityTracker && typeof activityTracker.stop === 'function') activityTracker.stop();
        if (monitoringWorker && typeof monitoringWorker.stop === 'function') monitoringWorker.stop();
        stopAutoBreakWatcher();
        clearAutoBreakReminderTimer();
        stopSessionHeartbeat();
        if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    } catch (err) {
        // Silently fail during exit cleanup
    }
});

app.on('second-instance', (event, commandLine, workingDirectory) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    }
});

// Session Tracking
let sessionStartTime = null;
let accumulatedBreakSeconds = 0;
let accumulatedAutoBreakSeconds = 0;
let breakStartTime = null;
let accumulatedMeetingSeconds = 0;
let meetingStartTime = null;
let monitoringState = 'IDLE'; // IDLE, ACTIVE, ON_BREAK, IN_MEETING

function resetInMemorySessionState() {
    sessionStartTime = null;
    accumulatedBreakSeconds = 0;
    accumulatedAutoBreakSeconds = 0;
    breakStartTime = null;
    resetAutoBreakReminder();
    accumulatedMeetingSeconds = 0;
    meetingStartTime = null;
    monitoringState = 'IDLE';
}

function getSessionData() {
    const now = Date.now();
    let sessionSeconds = 0;
    if (sessionStartTime) {
        sessionSeconds = Math.floor((now - sessionStartTime) / 1000);
    }

    let totalBreakSeconds = accumulatedBreakSeconds;
    let totalAutoBreakSeconds = accumulatedAutoBreakSeconds;

    if (breakStartTime && (monitoringState === 'ON_BREAK' || monitoringState === 'AUTO_BREAK')) {
        const currentBreakDuration = Math.floor((now - breakStartTime) / 1000);
        if (monitoringState === 'AUTO_BREAK') {
            totalAutoBreakSeconds += currentBreakDuration;
        } else {
            totalBreakSeconds += currentBreakDuration;
        }
    }

    let totalMeetingSeconds = accumulatedMeetingSeconds;
    if (meetingStartTime && monitoringState === 'IN_MEETING') {
        totalMeetingSeconds += Math.floor((now - meetingStartTime) / 1000);
    }

    return {
        sessionStartTime,
        accumulatedBreakSeconds,
        accumulatedAutoBreakSeconds,
        breakStartTime,
        autoBreakRecordedAt,
        autoBreakReminderSent,
        accumulatedMeetingSeconds,
        meetingStartTime,
        monitoringState,
        // Also keep these for scheduler reporting
        sessionSeconds,
        breakSeconds: totalBreakSeconds,
        autoBreakSeconds: totalAutoBreakSeconds,
        meetingSeconds: totalMeetingSeconds,
        status: monitoringState
    };
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 400,
        height: 540,
        frame: false, // Frameless window
        transparent: true, // Enable transparency
        hasShadow: false,
        resizable: false,
        maximizable: false,
        fullscreenable: false,
        show: false, // Don't show until ready-to-show
        icon: path.join(__dirname, 'renderer', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        autoHideMenuBar: true,
        title: "TrackDesk"
    });

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
        mainWindow.center();
    });

    // Open DevTools by default to help debugging
    // mainWindow.webContents.openDevTools();

    mainWindow.on('close', (event) => {
        if (!isQuitting && (monitoringState === 'ACTIVE' || monitoringState === 'ON_BREAK' || monitoringState === 'IN_MEETING' || monitoringState === 'AUTO_BREAK')) {
            event.preventDefault();
            mainWindow.hide();
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    checkAutoLogin();
    startMacAppObserver();
}

function startMacAppObserver() {
    if (process.platform !== 'darwin') return;

    const { spawn } = require('child_process');
    const helperPath = app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar.unpacked', 'scripts', 'macos-app-observer.swift')
        : path.join(__dirname, 'scripts', 'macos-app-observer.swift');

    try {
        logger.info(`Starting macOS App Observer: swift ${helperPath}`);
        const observer = spawn('swift', [helperPath]);

        observer.stdout.on('data', (data) => {
            try {
                const message = data.toString().trim();
                const json = JSON.parse(message);
                activityTracker.resetContinuousIdle(); // Activity!
                activityTracker.activityThisSecond = true;
                require('./services/activeAppTracker').setEventData(json);
            } catch (e) {
                // Not JSON or partial data
            }
        });

        observer.stderr.on('data', (data) => {
            logger.warn(`macOS App Observer Error: ${data.toString()}`);
        });

        observer.on('close', (code) => {
            logger.info(`macOS App Observer exited with code ${code}`);
            // Restart if not quitting
            if (!isQuitting) setTimeout(startMacAppObserver, 5000);
        });
    } catch (err) {
        logger.error(`Failed to start macOS App Observer: ${err.message}`);
    }
}


async function checkAutoLogin() {
    logger.info('Checking for auto-login session...');
    const saved = await sessionManager.getRawSession();

    if (saved && saved.userData) {
        currentUser = saved.userData;
        sessionStartTime = saved.sessionStartTime;
        accumulatedBreakSeconds = saved.accumulatedBreakSeconds || 0;
        accumulatedAutoBreakSeconds = saved.accumulatedAutoBreakSeconds || 0;
        breakStartTime = saved.breakStartTime;
        autoBreakRecordedAt = saved.autoBreakRecordedAt || null;
        autoBreakReminderSent = saved.autoBreakReminderSent || false;
        accumulatedMeetingSeconds = saved.accumulatedMeetingSeconds || 0;
        meetingStartTime = saved.meetingStartTime;
        monitoringState = saved.monitoringState;

        // NEW: Check for pending project update
        const projectUpdateRequired = saved.projectUpdateRequired || false;
        const pendingSessionData = saved.pendingSessionData || null;

        logger.info(`Auto-login successful for: ${currentUser.email}. State: ${monitoringState}. PendingUpdate: ${projectUpdateRequired}`);

        mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
        updateTrayMenu();

        // macOS Specific: Only start tracker if permissions granted
        let canStartTracker = true;
        if (process.platform === 'darwin') {
            const { systemPreferences } = require('electron');
            canStartTracker = systemPreferences.isTrustedAccessibilityClient(false);
        }

        if (canStartTracker) {
            activityTracker.start();
        } else {
            logger.warn('AutoLogin: Skipping activityTracker.start() due to missing macOS permissions.');
        }

        const reportQueue = require('./services/reportQueue');
        reportQueue.init();
        startSessionHeartbeat();

        // CRITICAL: Don't auto-start if there's a pending project update
        if (monitoringState === 'ACTIVE' || monitoringState === 'ON_BREAK' || monitoringState === 'AUTO_BREAK' || monitoringState === 'IN_MEETING') {
            checkMidnightAutoStop();
            if (monitoringState === 'IDLE') return;

            if (monitoringState === 'ACTIVE') {
                scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
                startAutoBreakWatcher();
                monitoringWorker.start();
            } else if (monitoringState === 'AUTO_BREAK' && autoBreakRecordedAt && !autoBreakReminderSent) {
                scheduleAutoBreakReminder(autoBreakRecordedAt);
            }

            if (sessionSaveInterval) clearInterval(sessionSaveInterval);
            sessionSaveInterval = setInterval(() => {
                sessionManager.saveSession(getSessionData());
            }, 30000);

            if (projectUpdateRequired) {
                logger.info(`Session has pending project update, but active monitoring is being restored.`);
            }
        } else if (projectUpdateRequired) {
            // Log pending state but keep in IDLE
            logger.info(`Session has pending project update. Keeping monitoring IDLE until update submitted.`);
            monitoringState = 'IDLE';
        }
    } else {
        logger.info('No valid session for auto-login.');
        mainWindow.loadFile(path.join(__dirname, 'renderer', 'login.html'));
    }
}

function updateTrayMenu() {
    if (!tray) return;

    const authenticatedMenu = [
        { label: `Logged in as: ${currentUser ? currentUser.firstName : 'User'}`, enabled: false },
        { label: 'Open App', click: () => mainWindow.show() },
        {
            label: 'Start Monitoring',
            click: async () => {
                if (currentUser) {
                    if (process.platform === 'darwin') {
                        const allowed = await macPermissionGuard.auditPermissions();
                        if (!allowed) return;
                    }
                    activityTracker.start(); // Ensure tracker starts
                    activityTracker.resetContinuousIdle();
                    scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
                    mainWindow.webContents.send('monitoring-state', true, 'manual');
                }
            }
        },
        {
            label: 'Stop Monitoring',
            click: () => {
                scheduler.stopMonitoring();
                mainWindow.webContents.send('monitoring-state', false, 'manual');
            }
        },
        { type: 'separator' },
        { label: 'Logout', click: () => ipcMain.emit('auth:logout') },
        {
            label: 'Exit', click: () => {
                isQuitting = true;
                app.quit();
            }
        }
    ];

    const unauthenticatedMenu = [
        { label: 'Please Login', enabled: false },
        { label: 'Open App', click: () => mainWindow.show() },
        { type: 'separator' },
        {
            label: 'Exit', click: () => {
                isQuitting = true;
                app.quit();
            }
        }
    ];

    const contextMenu = Menu.buildFromTemplate(currentUser ? authenticatedMenu : unauthenticatedMenu);
    tray.setContextMenu(contextMenu);
}

function createTray() {
    const iconPath = path.join(__dirname, 'renderer', 'icon.png');

    try {
        const iconExists = fs.existsSync(iconPath);
        tray = new Tray(iconExists ? iconPath : path.join(__dirname, 'node_modules/electron/dist/resources/default_app.asar/icon.png'));
    } catch (e) {
        logger.error(`Could not initialize tray icon: ${e.message}`);
    }

    if (tray) {
        tray.setToolTip('TrackDesk');
        updateTrayMenu();
        tray.on('double-click', () => {
            mainWindow.setAlwaysOnTop(true);
            mainWindow.show();
            mainWindow.restore();
            mainWindow.focus();
            setTimeout(() => mainWindow.setAlwaysOnTop(false), 500);
        });
    }
}

app.whenReady().then(async () => {
    // Audit permissions on macOS
    if (process.platform === 'darwin') {
        const allowed = await macPermissionGuard.auditPermissions();
        if (!allowed) {
            logger.warn('Initial permission audit failed. App may have limited functionality.');
        }
    }

    createWindow();
    createTray();
    logger.info('App is ready.');

    // Power Monitoring (Sleep/Shutdown)
    powerMonitor.on('suspend', async () => {
        logger.info(`System is suspending. Current state: ${monitoringState}`);
        logger.info('Persisting active session due to system suspend...');
        await sessionManager.saveSession(getSessionData());

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('monitoring-state-auto', 'SUSPENDED');
        }
    });

    powerMonitor.on('shutdown', async () => {
        logger.info(`System is shutting down. Current state: ${monitoringState}`);
        // We persist the state as-is so it can be resumed on restart
        await sessionManager.saveSession(getSessionData());
    });

    powerMonitor.on('resume', () => {
        logger.info('System resumed from sleep.');
        // The midnight check will handle it if the day changed while sleeping
        checkMidnightAutoStop();
        if (monitoringState === 'ACTIVE' && typeof scheduler.triggerImmediateCapture === 'function') {
            logger.info('Triggering recovery monitoring capture after resume...');
            scheduler.triggerImmediateCapture();
        }
    });

    // Midnight Auto-Stop Check (Every minute)
    setInterval(checkMidnightAutoStop, 60000);
});


app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// IPC Events
ipcMain.handle('start-monitoring', async () => {
    if (!currentUser) {
        logger.error('Monitoring failed to start: User not authenticated');
        return false;
    }

    if (process.platform === 'darwin') {
        const hasAccess = macPermissionGuard.checkAccessibility(false);
        const hasScreen = await macPermissionGuard.checkScreenRecording();
        if (!hasAccess || !hasScreen) {
            const allowed = await macPermissionGuard.auditPermissions();
            if (!allowed) return false;
        }
    }

    activityTracker.start();
    activityTracker.resetContinuousIdle();

    if (monitoringState === 'IDLE') {
        sessionStartTime = Date.now();
        accumulatedBreakSeconds = 0;
        accumulatedAutoBreakSeconds = 0;
    }

    if (breakStartTime) {
        const breakDuration = Math.floor((Date.now() - breakStartTime) / 1000);
        if (monitoringState === 'AUTO_BREAK') {
            accumulatedAutoBreakSeconds += breakDuration;
        } else {
            accumulatedBreakSeconds += breakDuration;
        }
        breakStartTime = null;
    }
    resetAutoBreakReminder();

    if (meetingStartTime) {
        accumulatedMeetingSeconds += Math.floor((Date.now() - meetingStartTime) / 1000);
        meetingStartTime = null;
    }

    monitoringState = 'ACTIVE';

    const currentState = {
        sessionStartTime,
        accumulatedBreakSeconds,
        accumulatedAutoBreakSeconds,
        breakStartTime,
        accumulatedMeetingSeconds,
        meetingStartTime,
        monitoringState
    };
    sessionManager.saveSession(currentState);

    scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
    startAutoBreakWatcher();
    monitoringWorker.start();

    // Start periodic saving every 30 seconds
    if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    sessionSaveInterval = setInterval(() => {
        sessionManager.saveSession(getSessionData());
    }, 30000);

    return true;
});

// Redundant listener removed - unified into pause-monitoring handler


ipcMain.handle('start-meeting', () => {
    // Consolidate current active state before switching
    if (breakStartTime) {
        const breakDuration = Math.floor((Date.now() - breakStartTime) / 1000);
        if (monitoringState === 'AUTO_BREAK') {
            accumulatedAutoBreakSeconds += breakDuration;
        } else {
            accumulatedBreakSeconds += breakDuration;
        }
        breakStartTime = null;
    }
    resetAutoBreakReminder();

    monitoringState = 'IN_MEETING';
    meetingStartTime = Date.now();

    // Immediate report for IN_MEETING state before stopping trackers
    scheduler.sendMonitoringReport(mainWindow, currentUser, getSessionData, null);

    stopAutoBreakWatcher();
    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();

    sessionManager.saveSession(getSessionData());
    return true;
});

const AUTO_BREAK_IDLE_SECONDS = 15 * 60;
let autoBreakCheckInterval = null;

function stopAutoBreakWatcher() {
    if (autoBreakCheckInterval) {
        clearInterval(autoBreakCheckInterval);
        autoBreakCheckInterval = null;
    }
}

function clearAutoBreakReminderTimer() {
    if (autoBreakReminderTimeout) {
        clearTimeout(autoBreakReminderTimeout);
        autoBreakReminderTimeout = null;
    }
}

function resetAutoBreakReminder() {
    clearAutoBreakReminderTimer();
    autoBreakRecordedAt = null;
    autoBreakReminderSent = false;
}

function scheduleAutoBreakReminder(recordedAt) {
    clearAutoBreakReminderTimer();

    if (monitoringState !== 'AUTO_BREAK' || autoBreakReminderSent || !recordedAt) return;

    const delay = Math.max(0, recordedAt + 30 * 60 * 1000 - Date.now());
    autoBreakReminderTimeout = setTimeout(() => {
        autoBreakReminderTimeout = null;
        sendAutoBreakReminder(recordedAt);
    }, delay);
}

async function sendAutoBreakReminder(recordedAt) {
    if (
        monitoringState !== 'AUTO_BREAK' ||
        autoBreakRecordedAt !== recordedAt ||
        autoBreakReminderSent ||
        !currentUser
    ) {
        return;
    }

    try {
        const response = await authenticatedFetch(
            'https://trackeradminweb-psi.vercel.app/api/monitor/auto-break-reminder',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({})
            }
        );

        if (response.ok) {
            if (monitoringState !== 'AUTO_BREAK' || autoBreakRecordedAt !== recordedAt) return;
            autoBreakReminderSent = true;
            logger.info('Auto-break reminder request accepted by the server.');
            try {
                await sessionManager.saveSession(getSessionData());
            } catch (err) {
                logger.error(`Failed to persist auto-break reminder state: ${err.message}`);
            }
            return;
        }

        logger.error(`Auto-break reminder API failed: ${response.status}`);
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            autoBreakReminderTimeout = setTimeout(() => {
                autoBreakReminderTimeout = null;
                sendAutoBreakReminder(recordedAt);
            }, 60 * 1000);
        }
    } catch (err) {
        logger.error(`Failed to send auto-break reminder request: ${err.message}`);
        autoBreakReminderTimeout = setTimeout(() => {
            autoBreakReminderTimeout = null;
            sendAutoBreakReminder(recordedAt);
        }, 60 * 1000);
    }
}

function bringMainWindowToFront() {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.show();
    if (typeof mainWindow.moveTop === 'function') mainWindow.moveTop();
    mainWindow.focus();
    if (typeof mainWindow.flashFrame === 'function') mainWindow.flashFrame(true);
    setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setAlwaysOnTop(false);
            mainWindow.setVisibleOnAllWorkspaces(false);
        }
    }, 2000);
}

let activeIdleNotification = null;

function showIdleNotification() {
    const title = 'Auto-Break Started';
    const body = 'You have been idle for 15 minutes. Tracking has been paused.';
    const iconPath = path.join(__dirname, 'renderer', 'icon.png');
    const rawIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : null;
    const icon = rawIcon && !rawIcon.isEmpty() ? rawIcon : undefined;

    const showTrayFallback = (reason) => {
        if (process.platform === 'win32' && tray && typeof tray.displayBalloon === 'function') {
            try {
                logger.warn(`Falling back to tray balloon notification (${reason}).`);
                tray.displayBalloon({
                    title,
                    content: body,
                    icon: icon || undefined
                });
            } catch (balloonErr) {
                logger.error(`Tray balloon fallback failed: ${balloonErr.message}`);
            }
        }
    };

    if (!Notification.isSupported()) {
        logger.warn('Desktop notifications are not supported on this system.');
        showTrayFallback('Notification.isSupported() returned false');
        return;
    }

    try {
        // Keep a module-level reference so V8 does not garbage-collect the toast before Windows shows it
        activeIdleNotification = new Notification({
            title,
            body,
            icon,
            silent: false
        });

        activeIdleNotification.on('show', () => {
            logger.info('Idle desktop notification shown by OS.');
        });

        activeIdleNotification.on('failed', (_event, error) => {
            logger.error(`Idle desktop notification failed on OS: ${error}`);
            showTrayFallback(`OS failed: ${error}`);
        });

        activeIdleNotification.on('click', () => {
            bringMainWindowToFront();
        });

        activeIdleNotification.on('close', () => {
            activeIdleNotification = null;
        });

        activeIdleNotification.show();
        logger.info('Idle desktop notification show() called.');
    } catch (err) {
        logger.error(`Failed to show idle desktop notification: ${err.message}`);
        showTrayFallback(err.message);
    }
}

function startAutoBreakWatcher() {
    stopAutoBreakWatcher();

    autoBreakCheckInterval = setInterval(() => {
        if (monitoringState !== 'ACTIVE') return;

        const idleSeconds = activityTracker.continuousIdleSeconds || 0;
        if (idleSeconds >= AUTO_BREAK_IDLE_SECONDS) {
            logger.info(`Auto-break triggered after ${idleSeconds} seconds of inactivity.`);
            if (triggerPauseMonitoring('auto_break')) {
                showIdleNotification();
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('monitoring-state-auto', 'AUTO_BREAK');
                    setTimeout(() => {
                        bringMainWindowToFront();
                    }, 1000);
                }
            }
        }
    }, 15000);
}

function triggerPauseMonitoring(breakType = 'break') {
    const type = breakType || 'break';
    const newState = (type === 'auto_break' ? 'AUTO_BREAK' : 'ON_BREAK');

    if (monitoringState === 'IDLE' || monitoringState === 'IN_MEETING') {
        return false;
    }

    // Only set the breakStartTime if we are not already in this state
    if (monitoringState !== newState) {
        // Consolidate current meeting if we were in one
        if (monitoringState === 'IN_MEETING' && meetingStartTime) {
            accumulatedMeetingSeconds += Math.floor((Date.now() - meetingStartTime) / 1000);
            meetingStartTime = null;
        }

        monitoringState = newState;
        resetAutoBreakReminder();
        // For auto-break, we backdate the start time to include the idle period
        if (type === 'auto_break') {
            breakStartTime = Date.now() - (AUTO_BREAK_IDLE_SECONDS * 1000);
        } else {
            breakStartTime = Date.now();
        }

        // Immediate report for pause state before stopping trackers
        const reportPromise = scheduler.sendMonitoringReport(mainWindow, currentUser, getSessionData, null, null, {
            breakType: type,
            idleThreshold: type === 'auto_break' ? AUTO_BREAK_IDLE_SECONDS : null,
            idleTimeAtTrigger: type === 'auto_break' ? AUTO_BREAK_IDLE_SECONDS : null
        });

        if (type === 'auto_break') {
            reportPromise.then(async (reported) => {
                if (!reported || monitoringState !== 'AUTO_BREAK' || !currentUser) {
                    logger.warn('Auto-break reminder timer was not started because the auto-break report was not confirmed.');
                    return;
                }

                autoBreakRecordedAt = Date.now();
                autoBreakReminderSent = false;
                scheduleAutoBreakReminder(autoBreakRecordedAt);
                await sessionManager.saveSession(getSessionData());
            }).catch((err) => {
                logger.error(`Failed to start auto-break reminder timer: ${err.message}`);
            });
        }
    }

    stopAutoBreakWatcher();
    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();

    sessionManager.saveSession(getSessionData());
    return true;
}

ipcMain.handle('pause-monitoring', (event, breakType) => {
    return triggerPauseMonitoring(breakType || 'break');
});

ipcMain.on('auth:login-success', async (event, userData) => {
    currentUser = userData;

    if (!currentUser.token) {
        try {
            const { session } = require('electron');
            const cookies = await session.defaultSession.cookies.get({ name: 'auth_token' });

            if (cookies && cookies.length > 0) {
                currentUser.token = cookies[0].value;
                logger.info(`Session cookie found for: ${currentUser.email}`);
            }
        } catch (err) {
            // Silently fail cookie extraction
        }
    }

    logger.info(`User session started: ${currentUser.email}. User Data: ${JSON.stringify(userData, null, 2)}`);

    // Save tenantId to a persistent local file (updated on login, never deleted on logout)
    if (userData && userData.tenantId) {
        try {
            const storage = require('./services/storageService');
            await storage.save('tenant.json', { tenantId: userData.tenantId });
            logger.info(`Storage: Persistent tenantId updated to ${userData.tenantId}`);
        } catch (storageErr) {
            logger.error(`Failed to save tenantId locally: ${storageErr.message}`);
        }
    }

    // Restore or Init Session
    const savedSession = await sessionManager.loadSession(currentUser.id || currentUser._id || currentUser.userId);

    // Save current user data into session state for future auto-login
    await sessionManager.saveSession({ userData: currentUser });

    const toEpochMs = (val) => {
        if (typeof val === 'number' && !Number.isNaN(val)) return val;
        if (typeof val === 'string' || val instanceof Date) {
            const parsed = new Date(val).getTime();
            return Number.isNaN(parsed) ? null : parsed;
        }
        return null;
    };

    const remoteActive = currentUser.activeSession;
    const todayStr = new Date().toDateString();
    const remoteStartMs = remoteActive ? toEpochMs(remoteActive.sessionStartTime) : null;
    const hasElapsed = remoteActive && typeof remoteActive.elapsedSessionSeconds === 'number' && remoteActive.elapsedSessionSeconds > 0;
    const isSameDay = remoteStartMs ? new Date(remoteStartMs).toDateString() === todayStr : hasElapsed;

    if (remoteActive && (remoteStartMs || hasElapsed) && isSameDay && !remoteActive.monitoringDone) {
        // Device A -> Device B handoff: restore active session from backend
        if (typeof remoteActive.elapsedSessionSeconds === 'number') {
            sessionStartTime = Date.now() - (remoteActive.elapsedSessionSeconds * 1000);
        } else {
            sessionStartTime = remoteStartMs;
        }
        accumulatedBreakSeconds = remoteActive.accumulatedBreakSeconds || 0;
        accumulatedAutoBreakSeconds = remoteActive.accumulatedAutoBreakSeconds || 0;
        breakStartTime = toEpochMs(remoteActive.breakStartTime);
        autoBreakRecordedAt = toEpochMs(remoteActive.autoBreakRecordedAt);
        autoBreakReminderSent = Boolean(remoteActive.autoBreakReminderSent);
        accumulatedMeetingSeconds = remoteActive.accumulatedMeetingSeconds || 0;
        meetingStartTime = toEpochMs(remoteActive.meetingStartTime);
        monitoringState = remoteActive.monitoringState || 'ACTIVE';

        await sessionManager.saveSession(getSessionData());
        logger.info(`Session handed off from another device. State: ${monitoringState}, sessionStartTime: ${sessionStartTime}`);

        if (monitoringState !== 'IDLE') {
            if (sessionSaveInterval) clearInterval(sessionSaveInterval);
            sessionSaveInterval = setInterval(() => {
                sessionManager.saveSession(getSessionData());
            }, 30000);
        }

        if (monitoringState === 'ACTIVE') {
            scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
            startAutoBreakWatcher();
            monitoringWorker.start();
        } else if (monitoringState === 'AUTO_BREAK' && autoBreakRecordedAt && !autoBreakReminderSent) {
            scheduleAutoBreakReminder(autoBreakRecordedAt);
        }
    } else if (savedSession && savedSession.sessionStartTime) {
        sessionStartTime = savedSession.sessionStartTime;
        accumulatedBreakSeconds = savedSession.accumulatedBreakSeconds;
        breakStartTime = savedSession.breakStartTime;
        autoBreakRecordedAt = savedSession.autoBreakRecordedAt || null;
        autoBreakReminderSent = savedSession.autoBreakReminderSent || false;
        accumulatedMeetingSeconds = savedSession.accumulatedMeetingSeconds;
        meetingStartTime = savedSession.meetingStartTime;
        monitoringState = savedSession.monitoringState;

        logger.info(`Session restored from local storage. State: ${monitoringState}`);

        // Auto-start if monitoring was active before restart
        if (monitoringState === 'ACTIVE') {
            scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
            startAutoBreakWatcher();
            monitoringWorker.start();

            if (sessionSaveInterval) clearInterval(sessionSaveInterval);
            sessionSaveInterval = setInterval(() => {
                sessionManager.saveSession(getSessionData());
            }, 30000);
        } else if (monitoringState === 'AUTO_BREAK' && autoBreakRecordedAt && !autoBreakReminderSent) {
            scheduleAutoBreakReminder(autoBreakRecordedAt);
        }
    } else {
        resetInMemorySessionState();
    }

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    updateTrayMenu();

    // Start activity tracking on login success
    activityTracker.start();

    // Initialize Report Queue & 30s Session Heartbeat
    reportQueue.init();
    startSessionHeartbeat();
});

async function forceLocalLogout(reason = 'session_taken_over') {
    if (!currentUser) return;
    logger.warn(`Force local logout triggered. Reason: ${reason}`);

    currentUser = null;
    stopSessionHeartbeat();
    stopAutoBreakWatcher();
    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();
    if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    sessionSaveInterval = null;
    resetInMemorySessionState();
    await sessionManager.clearSession();
    await reportQueue.clearQueue();

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'renderer', 'login.html'), {
            query: { reason }
        });
        bringMainWindowToFront();
    }
    updateTrayMenu();
}

function stopSessionHeartbeat() {
    if (sessionHeartbeatInterval) {
        clearInterval(sessionHeartbeatInterval);
        sessionHeartbeatInterval = null;
    }
}

function startSessionHeartbeat() {
    stopSessionHeartbeat();

    sessionHeartbeatInterval = setInterval(async () => {
        if (!currentUser) {
            stopSessionHeartbeat();
            return;
        }

        try {
            const deviceId = await deviceService.getDeviceId();
            const response = await authenticatedFetch(
                `https://trackeradminweb-psi.vercel.app/api/auth/session-status?deviceId=${encodeURIComponent(deviceId)}`
            );
            // 404 is ignored for backward compatibility if backend route is not deployed yet.
            if (!response.ok && response.status !== 401 && response.status !== 404) {
                logger.warn(`Session heartbeat returned status ${response.status}`);
            }
        } catch (err) {
            // Network errors during offline periods should not log the user out
            logger.warn(`Session heartbeat error: ${err.message}`);
        }
    }, 30 * 1000);
}

ipcMain.on('auth:logout', async () => {
    logger.info(`User logged out: ${currentUser ? currentUser.email : 'unknown'}`);
    currentUser = null;
    stopSessionHeartbeat();
    stopAutoBreakWatcher();
    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();
    if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    sessionSaveInterval = null;
    resetInMemorySessionState();
    await sessionManager.clearSession();

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'renderer', 'login.html'));
    }
    updateTrayMenu();
});

ipcMain.handle('auth:get-user', () => {
    return currentUser;
});

ipcMain.handle('auth:get-device-id', async () => {
    return await deviceService.getDeviceId();
});

function extractAuthTokenFromHeaders(headers) {
    if (!headers) return null;

    let setCookies = [];
    if (typeof headers.getSetCookie === 'function') {
        setCookies = headers.getSetCookie();
    } else {
        const raw = headers.get('set-cookie');
        if (raw) setCookies = [raw];
    }

    for (const cookieStr of setCookies) {
        const match = cookieStr.match(/(?:^|,\s*)auth_token=([^;]+)/);
        if (match && match[1]) {
            return match[1];
        }
    }
    return null;
}

ipcMain.handle('auth:login', async (_event, { email, password } = {}) => {
    try {
        const deviceId = await deviceService.getDeviceId();
        if (typeof deviceId !== 'string' || deviceId.trim().length === 0) {
            throw new Error('A device ID is required to log in');
        }

        const loginUrl = 'https://trackeradminweb-psi.vercel.app/api/auth/login';
        const loginHeaders = {
            'Content-Type': 'application/json',
            'x-device-id': deviceId,
            'x-tracker-version': app.getVersion()
        };
        logger.info(`Sending login request to ${loginUrl}. Outgoing headers: ${JSON.stringify(loginHeaders)}`);
        const response = await fetch(loginUrl, {
            method: 'POST',
            headers: loginHeaders,
            body: JSON.stringify({ email, password, deviceId })
        });

        const result = await response.json();
        const headerToken = extractAuthTokenFromHeaders(response.headers);
        const bodyToken = (result && result.data && result.data.token) || (result && result.token) || null;
        const token = headerToken || bodyToken;

        if (result && result.success && !token) {
            logger.warn('Login succeeded but no auth_token cookie or token field was found in response.');
        }

        return { ok: response.ok, status: response.status, result, token };
    } catch (err) {
        logger.error(`Login request failed: ${err.message}`);
        return { ok: false, status: 0, error: err.message };
    }
});

const REMEMBERED_CREDS_FILE = 'remembered_credentials.json';

ipcMain.handle('auth:save-remembered-credentials', async (_event, { email, password, rememberMe } = {}) => {
    const storage = require('./services/storageService');
    try {
        if (!rememberMe || !email || !password) {
            await storage.delete(REMEMBERED_CREDS_FILE);
            return true;
        }

        if (!safeStorage.isEncryptionAvailable()) {
            logger.warn('safeStorage encryption is unavailable; skipping password persistence.');
            return false;
        }

        const encryptedPassword = safeStorage.encryptString(password).toString('base64');
        await storage.save(REMEMBERED_CREDS_FILE, { email, encryptedPassword });
        return true;
    } catch (err) {
        logger.error(`Failed to save remembered credentials: ${err.message}`);
        return false;
    }
});

ipcMain.handle('auth:get-remembered-credentials', async () => {
    const storage = require('./services/storageService');
    try {
        const saved = await storage.load(REMEMBERED_CREDS_FILE);
        if (!saved || !saved.email) return null;

        if (!saved.encryptedPassword || !safeStorage.isEncryptionAvailable()) {
            return { email: saved.email, password: '' };
        }

        const password = safeStorage.decryptString(Buffer.from(saved.encryptedPassword, 'base64'));
        return { email: saved.email, password };
    } catch (err) {
        logger.warn(`Failed to decrypt remembered credentials: ${err.message}`);
        return null;
    }
});

ipcMain.on('auth:open-logs', () => {
    const logPath = logger.getLogFilePath();
    if (fs.existsSync(logPath)) {
        try {
            const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
            const content = fs.readFileSync(logPath, 'utf8');
            const lines = content.split('\n');
            const filteredLines = lines.filter(line => line.includes(`[${today}`));

            if (filteredLines.length === 0) {
                // If no logs for today, maybe show a message or just the last few lines?
                // For now, let's just create an empty or "No logs for today" file
                filteredLines.push(`[${new Date().toISOString()}] INFO: No logs found for today (${today}).`);
            }

            const tempLogPath = path.join(path.dirname(logPath), 'today_logs.txt');
            fs.writeFileSync(tempLogPath, filteredLines.join('\n'));
            shell.openPath(tempLogPath);
        } catch (err) {
            logger.error(`Failed to filter logs: ${err.message}`);
            shell.openPath(logPath); // Fallback to original
        }
    } else {
        logger.error(`Log file not found at: ${logPath}`);
    }
});

ipcMain.on('open-external', (event, url) => {
    if (url) shell.openExternal(url);
});
ipcMain.on('minimize-app', () => {
    if (mainWindow) mainWindow.minimize();
});

// API: Get Cloudinary Credentials
ipcMain.handle('api:get-cloudinary-credentials', async () => {
    try {
        const { fetchCloudinaryCredentials } = require('./services/cloudinaryConfigService');
        return await fetchCloudinaryCredentials();
    } catch (err) {
        logger.error(`IPC Handler api:get-cloudinary-credentials failed: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// Helper for authenticated HTTP requests
async function authenticatedFetch(url, options = {}) {
    if (!options.headers) {
        options.headers = {};
    }
    if (currentUser && currentUser.token) {
        options.headers['Cookie'] = `auth_token=${currentUser.token}`;
    }
    options.headers['x-device-id'] = await deviceService.getDeviceId();
    options.headers['x-tracker-version'] = app.getVersion();

    const response = await fetch(url, options);
    if (response.status === 401 && currentUser) {
        let reason = 'token_expired';
        try {
            const clone = response.clone();
            const body = await clone.json();
            if (body && body.code === 'SESSION_TAKEN_OVER') {
                reason = 'session_taken_over';
            }
        } catch (e) { }

        if (currentUser.token || reason === 'session_taken_over') {
            await forceLocalLogout(reason);
        } else {
            logger.warn(`401 received for ${url} while currentUser.token is missing; skipping forced logout.`);
        }
    }
    return response;
}

const PENDING_UPDATE_MAX_AGE_DAYS = 0; // 0 = expire all previous days' pending updates (only today)

function filterRecentPendingUpdates(pendingUpdates = []) {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - PENDING_UPDATE_MAX_AGE_DAYS);
    const cutoffMs = cutoff.getTime();

    return pendingUpdates.filter((item) => {
        if (!item || !item.date) return false;
        const itemDate = new Date(item.date);
        if (Number.isNaN(itemDate.getTime())) return false;
        itemDate.setHours(0, 0, 0, 0);
        return itemDate.getTime() >= cutoffMs;
    });
}

// API: Check for pending project updates
ipcMain.handle('api:check-pending-updates', async (event) => {
    if (!currentUser) {
        logger.warn('Cannot check pending updates: No user logged in');
        return { success: false, message: 'No user logged in' };
    }

    try {
        const userId = currentUser.id || currentUser._id || currentUser.userId;
        const response = await authenticatedFetch(`https://trackeradminweb-psi.vercel.app/api/monitor/pending-updates?userId=${userId}`);
        const data = await response.json();

        if (data.success && data.data.pendingUpdates && data.data.pendingUpdates.length > 0) {
            const totalCount = data.data.pendingUpdates.length;
            const recentUpdates = filterRecentPendingUpdates(data.data.pendingUpdates);
            const expiredCount = totalCount - recentUpdates.length;

            if (expiredCount > 0) {
                logger.info(`Pending updates: Expired/ignored ${expiredCount} record(s) older than ${PENDING_UPDATE_MAX_AGE_DAYS} days.`);
            }

            if (recentUpdates.length > 0) {
                logger.info(`Pending updates found: ${recentUpdates.length} recent record(s)`);
                return {
                    success: true,
                    hasPending: true,
                    data: {
                        ...data.data,
                        pendingUpdates: recentUpdates
                    }
                };
            }
        }

        logger.info('No pending updates found');
        return { success: true, hasPending: false };
    } catch (err) {
        logger.error(`Failed to check pending updates: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// API: Get all projects for stop modal
ipcMain.handle('api:get-all-projects', async (event) => {
    if (!currentUser) {
        logger.warn('Cannot get projects: No user logged in');
        return { success: false, message: 'No user logged in' };
    }

    try {
        const userId = currentUser.id || currentUser._id || currentUser.userId;
        const response = await authenticatedFetch(`https://trackeradminweb-psi.vercel.app/api/monitor/pending-updates?userId=${userId}`);
        const data = await response.json();

        if (data.success && data.allProject) {
            logger.info(`All projects fetched: ${data.allProject.length} projects`);
            return {
                success: true,
                projects: data.allProject
            };
        }

        logger.info('No projects found');
        return { success: true, projects: [] };
    } catch (err) {
        logger.error(`Failed to get all projects: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// API: Submit project updates for pending session
ipcMain.handle('api:submit-pending-updates', async (event, payload) => {
    if (!currentUser) {
        logger.warn('Cannot submit updates: No user logged in');
        return { success: false, message: 'No user logged in' };
    }

    try {
        const userId = currentUser.id || currentUser._id || currentUser.userId;

        const submitPayload = {
            _id: payload._id,
            userId: userId,
            projects: payload.projects // Array of { projectId, update, hoursWorked }
        };

        logger.info(`Submitting project updates for session: ${payload._id}`);

        const response = await authenticatedFetch('https://trackeradminweb-psi.vercel.app/api/monitor/update-projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(submitPayload)
        });

        if (response.ok) {
            const result = await response.json();
            logger.info(`Project updates submitted successfully`);
            return { success: true, data: result };
        } else {
            const errorText = await response.text();
            logger.error(`Submit updates API failed: ${response.status} ${errorText}`);
            return { success: false, error: `API Error: ${response.status}` };
        }
    } catch (err) {
        logger.error(`Failed to submit project updates: ${err.message}`);
        return { success: false, error: err.message };
    }
});

let isStopping = false;

async function internalStopMonitoring(projectData, skipFinalReport = false, isMidnightStop = false) {
    if (monitoringState === 'IDLE' || isStopping) return false;
    isStopping = true;

    // Cache current state for the final report before we reset everything
    const finalSessionData = getSessionData();
    const currentStateBeforeStop = monitoringState;

    // Calculate effective work time to avoid nagging for empty/break sessions
    const stats = finalSessionData;
    const workSeconds = stats.sessionSeconds - (stats.breakSeconds || 0) - (stats.autoBreakSeconds || 0) - (stats.meetingSeconds || 0);
    const hasSubstantialWork = workSeconds > 60; // More than 1 minute of work
    const projectUpdateRequired = isMidnightStop && hasSubstantialWork;

    logger.info(`Stopping monitoring (Manual/Auto). Status: ${currentStateBeforeStop}. IsMidnightStop: ${isMidnightStop}. WorkSeconds: ${workSeconds}. RequiredUpdate: ${projectUpdateRequired}`);

    // Set state to IDLE early to prevent any other intervals (scheduler, midnight check) from re-triggering
    monitoringState = 'IDLE';

    try {
        // Immediate report for IDLE/STOP state before resetting trackers
        if (!skipFinalReport) {
            // Pass projectUpdateRequired flag to API if midnight stop and work was done
            // Use await to ensure report is sent (or enqueued) before app exit
            await scheduler.sendMonitoringReport(mainWindow, currentUser, () => finalSessionData, null, projectData, {
                isFinal: true,
                projectUpdateRequired: projectUpdateRequired
            });
        }

        stopAutoBreakWatcher();
        scheduler.stopMonitoring();
        activityTracker.stop();
        monitoringWorker.stop();

        if (sessionSaveInterval) clearInterval(sessionSaveInterval);
        sessionSaveInterval = null;

        // Reset live session state
        sessionStartTime = null;
        accumulatedBreakSeconds = 0;
        accumulatedAutoBreakSeconds = 0;
        breakStartTime = null;
        resetAutoBreakReminder();
        accumulatedMeetingSeconds = 0;
        meetingStartTime = null;

        // Reset local session state without logging out
        if (projectUpdateRequired) {
            // Specifically for midnight stop, we MUST ensure the flag is set in regional state before reset
            await sessionManager.saveSession({
                projectUpdateRequired: true,
                monitoringState: 'IDLE'
            });
        }

        await sessionManager.resetMonitoringState();

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('monitoring-state', false, isMidnightStop ? 'midnight' : 'auto');
        }

        // NEW: Auto-close app after midnight stop
        if (isMidnightStop) {
            logger.info('Exiting app after midnight auto-stop.');
            // Small delay to ensure any remaining logs/IPC are processed
            setTimeout(() => {
                app.quit();
            }, 1000);
        }
    } finally {
        isStopping = false;
    }

    return false;
}

function checkMidnightAutoStop() {
    if (monitoringState === 'IDLE') return;

    const now = new Date();
    const currentDate = now.toDateString();

    // 1. Precise midnight check (current hour is 0)
    const isMidnight = now.getHours() === 0;

    // 2. Cross-day check (session started on a previous date)
    // This handles the case where the computer was asleep during midnight and just woke up
    const sessionDate = sessionStartTime ? new Date(sessionStartTime).toDateString() : currentDate;
    const isDifferentDay = sessionDate !== currentDate;

    if ((isMidnight || isDifferentDay) && lastMidnightStopDate !== currentDate) {
        logger.info(`Midnight auto-stop condition met. (Midnight: ${isMidnight}, DifferentDay: ${isDifferentDay}). Stopping monitoring automatically...`);
        lastMidnightStopDate = currentDate;

        // Force stop monitoring immediately - mark as midnight stop to trigger pending update workflow
        internalStopMonitoring(null, false, true);

        if (mainWindow && !mainWindow.isDestroyed()) {
            bringMainWindowToFront();
            mainWindow.webContents.send('midnight-auto-stop');
        }
    }
}


ipcMain.handle('stop-monitoring', (event, projectData) => {
    return internalStopMonitoring(projectData);
});

ipcMain.handle('get-monitoring-state', () => {
    return monitoringState;
});

ipcMain.handle('get-session-stats', () => {
    const now = Date.now();
    return {
        sessionStartTime,
        breakStartTime,
        meetingStartTime,
        accumulatedBreakSeconds,
        accumulatedAutoBreakSeconds,
        accumulatedMeetingSeconds,
        status: monitoringState,
        currentTime: now
    };
});

ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});

ipcMain.handle('api:get-pending-updates', async (event, userId) => {
    try {
        const response = await authenticatedFetch(`https://trackeradminweb-psi.vercel.app/api/monitor/pending-updates?userId=${userId}`);
        if (!response.ok) throw new Error(`API Error: ${response.status}`);
        const result = await response.json();
        // Return the whole data object if pendingUpdate is true
        if (result.pendingUpdate && result.data) {
            return result.data;
        }
        return null;
    } catch (err) {
        logger.error(`Failed to fetch pending updates: ${err.message}`);
        return null;
    }
});


ipcMain.handle('api:submit-project-updates', async (event, payload) => {
    try {
        const response = await authenticatedFetch('https://trackeradminweb-psi.vercel.app/api/monitor/update-projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`API Error: ${response.status} ${errorText}`);
        }

        const result = await response.json();
        logger.info(`Project updates submitted successfully. Session ID: ${payload._id || 'N/A'}`);
        // Reset the local flag so it doesn't prompt again on restart
        await sessionManager.saveSession({ projectUpdateRequired: false });
        return { success: true, data: result };
    } catch (err) {
        logger.error(`Failed to submit project updates: ${err.message}`);
        return { success: false, error: err.message };
    }
});

// macOS Permission API
ipcMain.handle('api:check-permissions', async () => {
    if (process.platform !== 'darwin') return { success: true, accessibility: true, screenRecording: true };

    const accessibility = macPermissionGuard.checkAccessibility(false);
    const screenRecording = await macPermissionGuard.checkScreenRecording();

    return {
        success: true,
        accessibility,
        screenRecording
    };
});

ipcMain.handle('api:request-permissions', async () => {
    if (process.platform !== 'darwin') return true;
    return await macPermissionGuard.auditPermissions();
});
