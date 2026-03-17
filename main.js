const { app, BrowserWindow, Tray, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// We require these but don't initialize until ready
const logger = require('./logger');
const scheduler = require('./scheduler');
const activityTracker = require('./services/activityTracker');
const monitoringWorker = require('./services/monitoringWorker');
const sessionManager = require('./services/sessionManager');
const macPermissionGuard = require('./services/macOSPermissionGuard');


let mainWindow;
let tray;
let isQuitting = false;
let currentUser = null;
let sessionSaveInterval = null;
let lastMidnightStopDate = null;

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    console.log('Another instance is already running. Focusing that instance and exiting...');
    app.quit();
    return; // Stop execution of this script
}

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

function getSessionData() {
    const now = Date.now();
    let sessionSeconds = 0;
    if (sessionStartTime) {
        sessionSeconds = Math.floor((now - sessionStartTime) / 1000);
    }

    let totalBreakSeconds = accumulatedBreakSeconds;
    let totalAutoBreakSeconds = accumulatedAutoBreakSeconds;

    if (breakStartTime) {
        const currentBreakDuration = Math.floor((now - breakStartTime) / 1000);
        if (monitoringState === 'AUTO_BREAK') {
            totalAutoBreakSeconds += currentBreakDuration;
        } else {
            totalBreakSeconds += currentBreakDuration;
        }
    }

    let totalMeetingSeconds = accumulatedMeetingSeconds;
    if (meetingStartTime) {
        totalMeetingSeconds += Math.floor((now - meetingStartTime) / 1000);
    }

    return {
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
        hasShadow: true,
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
        if (!isQuitting) {
            event.preventDefault();
            mainWindow.hide();
        }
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
        accumulatedMeetingSeconds = saved.accumulatedMeetingSeconds || 0;
        meetingStartTime = saved.meetingStartTime;
        monitoringState = saved.monitoringState;

        logger.info(`Auto-login successful for: ${currentUser.email}. State: ${monitoringState}`);

        mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
        updateTrayMenu();
        activityTracker.start();

        const reportQueue = require('./services/reportQueue');
        reportQueue.init();

        if (monitoringState === 'ACTIVE') {
            scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
            monitoringWorker.start();

            if (sessionSaveInterval) clearInterval(sessionSaveInterval);
            sessionSaveInterval = setInterval(() => {
                sessionManager.saveSession(getSessionData());
            }, 30000);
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
            click: () => {
                if (currentUser) {
                    activityTracker.start(); // Ensure tracker starts
                    activityTracker.resetContinuousIdle();
                    scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
                    mainWindow.webContents.send('monitoring-state', true);
                }
            }
        },
        {
            label: 'Stop Monitoring',
            click: () => {
                scheduler.stopMonitoring();
                mainWindow.webContents.send('monitoring-state', false);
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
        await macPermissionGuard.auditPermissions();
    }

    createWindow();
    createTray();
    logger.info('App is ready.');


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
ipcMain.handle('start-monitoring', () => {
    if (!currentUser) {
        logger.error('Monitoring failed to start: User not authenticated');
        return false;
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

    if (monitoringState === 'IN_MEETING' && meetingStartTime) {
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
    monitoringState = 'IN_MEETING';
    meetingStartTime = Date.now();

    // Immediate report for IN_MEETING state before stopping trackers
    scheduler.sendMonitoringReport(mainWindow, currentUser, getSessionData, null);

    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();

    sessionManager.saveSession(getSessionData());
    return true;
});

ipcMain.handle('pause-monitoring', (event, breakType) => {
    const type = breakType || 'break';
    monitoringState = (type === 'auto_break' ? 'AUTO_BREAK' : 'ON_BREAK');

    // For auto-break, we backdate the start time to include the idle period
    if (type === 'auto_break') {
        breakStartTime = Date.now() - (120 * 1000);
    } else {
        breakStartTime = Date.now();
    }

    // Immediate report for pause state before stopping trackers
    scheduler.sendMonitoringReport(mainWindow, currentUser, getSessionData, null, null, {
        breakType: type,
        idleThreshold: type === 'auto_break' ? 120 : null,
        idleTimeAtTrigger: type === 'auto_break' ? 120 : null
    });

    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();

    sessionManager.saveSession(getSessionData());
    return true;
});

ipcMain.on('auth:login-success', async (event, userData) => {
    currentUser = userData;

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

    logger.info(`User session started: ${currentUser.email}`);

    // Restore or Init Session
    const savedSession = await sessionManager.loadSession(currentUser.id || currentUser._id || currentUser.userId);

    // Save current user data into session state for future auto-login
    await sessionManager.saveSession({ userData: currentUser });

    if (savedSession && savedSession.sessionStartTime) {
        sessionStartTime = savedSession.sessionStartTime;
        accumulatedBreakSeconds = savedSession.accumulatedBreakSeconds;
        breakStartTime = savedSession.breakStartTime;
        accumulatedMeetingSeconds = savedSession.accumulatedMeetingSeconds;
        meetingStartTime = savedSession.meetingStartTime;
        monitoringState = savedSession.monitoringState;

        logger.info(`Session restored from local storage. State: ${monitoringState}`);

        // If it was active, resume monitoring
        if (monitoringState === 'ACTIVE') {
            scheduler.startMonitoring(mainWindow, currentUser, getSessionData);
            monitoringWorker.start();

            if (sessionSaveInterval) clearInterval(sessionSaveInterval);
            sessionSaveInterval = setInterval(() => {
                sessionManager.saveSession(getSessionData());
            }, 30000);
        }
    }

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    updateTrayMenu();

    // Start activity tracking on login success
    activityTracker.start();

    // Initialize Report Queue
    const reportQueue = require('./services/reportQueue');
    reportQueue.init();
});

ipcMain.on('auth:logout', () => {
    logger.info(`User logged out: ${currentUser ? currentUser.email : 'unknown'}`);
    currentUser = null;
    if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    sessionSaveInterval = null;
    sessionManager.clearSession();

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'login.html'));
    updateTrayMenu();
});

ipcMain.handle('auth:get-user', () => {
    return currentUser;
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

function internalStopMonitoring(projectData) {
    if (monitoringState === 'IDLE') return false;

    logger.info(`Stopping monitoring (Manual/Auto). Status: ${monitoringState}`);

    // Immediate report for IDLE/STOP state before resetting trackers
    scheduler.sendMonitoringReport(mainWindow, currentUser, getSessionData, null, projectData, { isFinal: true });

    scheduler.stopMonitoring();
    activityTracker.stop();
    monitoringWorker.stop();

    if (sessionSaveInterval) clearInterval(sessionSaveInterval);
    sessionSaveInterval = null;
    sessionManager.clearSession();

    sessionStartTime = null;
    accumulatedBreakSeconds = 0;
    breakStartTime = null;
    accumulatedMeetingSeconds = 0;
    meetingStartTime = null;
    monitoringState = 'IDLE';

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('monitoring-state', false);
    }

    return false;
}

function checkMidnightAutoStop() {
    const now = new Date();
    const currentHour = now.getHours();
    const currentDate = now.toDateString();

    if (currentHour === 0 && monitoringState !== 'IDLE' && lastMidnightStopDate !== currentDate) {
        logger.info('Midnight auto-stop condition met. Notifying renderer...');
        lastMidnightStopDate = currentDate;

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setAlwaysOnTop(true);
            mainWindow.show();
            mainWindow.restore();
            mainWindow.focus();
            setTimeout(() => mainWindow.setAlwaysOnTop(false), 2000);

            mainWindow.webContents.send('midnight-auto-stop');
        }
    }
}

ipcMain.handle('stop-monitoring', (event, projectData) => {
    return internalStopMonitoring(projectData);
});

ipcMain.handle('get-monitoring-state', () => {
    return scheduler.isMonitoring();
});

ipcMain.handle('get-session-stats', () => {
    const now = Date.now();
    return {
        sessionStartTime,
        breakStartTime,
        meetingStartTime,
        accumulatedBreakSeconds,
        accumulatedMeetingSeconds,
        currentTime: now
    };
});

ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});
