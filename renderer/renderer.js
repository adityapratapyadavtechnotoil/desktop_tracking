const startBtn = document.getElementById('start-btn');
const breakBtn = document.getElementById('break-btn');
const meetingBtn = document.getElementById('meeting-btn');
const breakModal = document.getElementById('break-modal');
const modalResumeBtn = document.getElementById('modal-resume-btn');
const resumeBtn = document.getElementById('resume-btn');
const stopBtn = document.getElementById('stop-btn');
const logoutBtn = document.getElementById('logout-btn');
const minimizeBtn = document.getElementById('minimize-btn');

const statusText = document.getElementById('status-text');
const statusBadge = document.getElementById('status-badge');
const sessionContainer = document.getElementById('session-container');
const lastUploadTime = document.getElementById('last-upload-time');

const sessionTimer = document.getElementById('session-timer');
const breakTimer = document.getElementById('break-timer');
const meetingTimer = document.getElementById('meeting-timer');

const idleControls = document.getElementById('idle-controls');
const activeControls = document.getElementById('active-controls');
const breakControls = document.getElementById('break-controls');

const userName = document.getElementById('user-name');
const userEmail = document.getElementById('user-email');
const avatarCircle = document.getElementById('avatar-circle');

const controller = window.MonitoringController;

// UI Update Logic based on state
function updateStateUI(state) {
    // Reset control visibility
    idleControls.classList.add('hidden');
    activeControls.classList.add('hidden');
    breakControls.classList.add('hidden');

    // Reset badge classes
    sessionContainer.classList.remove('active', 'break', 'in-meeting');

    switch (state) {
        case 'IDLE':
            statusText.innerText = 'Idle';
            idleControls.classList.remove('hidden');
            break;
        case 'ACTIVE':
            statusText.innerText = 'Monitoring Active';
            sessionContainer.classList.add('active');
            activeControls.classList.remove('hidden');
            break;
        case 'ON_BREAK':
            statusText.innerText = 'On Break';
            sessionContainer.classList.add('break');
            breakControls.classList.remove('hidden');
            break;
        case 'IN_MEETING':
            statusText.innerText = 'In Meeting';
            sessionContainer.classList.add('in-meeting');
            breakControls.classList.remove('hidden');
            break;
        case 'AUTO_BREAK':
            statusText.innerText = 'Auto Break (Idle)';
            sessionContainer.classList.add('break'); // Reuse break styling
            breakControls.classList.remove('hidden');
            break;
    }
}

// Controller Initialization
controller.init({
    onStateChange: (state) => {
        updateStateUI(state);
    },
    onTimerUpdate: (data) => {
        if (sessionTimer) sessionTimer.innerText = data.sessionTime;
        if (breakTimer) breakTimer.innerText = data.breakTime;
        if (meetingTimer) meetingTimer.innerText = data.meetingTime;

        // Optionally show auto-break time in UI if element exists
        const autoBreakTimer = document.getElementById('auto-break-timer');
        if (autoBreakTimer) autoBreakTimer.innerText = data.autoBreakTime;
    }
});

// Event Listeners for Buttons
if (startBtn) startBtn.addEventListener('click', () => controller.start());
if (breakBtn) breakBtn.addEventListener('click', () => controller.break());
if (meetingBtn) meetingBtn.addEventListener('click', () => controller.meeting());
if (resumeBtn) resumeBtn.addEventListener('click', () => controller.resume());
if (stopBtn) stopBtn.addEventListener('click', () => controller.stop());

if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
        if (controller.state !== 'IDLE') {
            // Open Project Work Update form, save to MongoDB, stop monitoring, then sign out
            controller.stop({ logoutAfterStop: true });
            return;
        }
        if (confirm("Are you sure you want to logout?")) {
            window.electronAPI.logout();
        }
    });
}

const viewLogsBtn = document.getElementById('view-logs-btn');
if (viewLogsBtn) {
    viewLogsBtn.addEventListener('click', () => {
        window.electronAPI.openLogs();
    });
}

if (minimizeBtn) {
    minimizeBtn.addEventListener('click', () => {
        window.electronAPI.minimizeApp();
    });
}

// Real-time updates from Backend (Success/Error logs)
window.electronAPI.onStatusUpdate((data) => {
    // No-op - Last upload section removed
});

// Sync state if it changes from Tray
window.electronAPI.onMonitoringState((isRunning, reason) => {
    if (!isRunning && controller.state !== 'IDLE') {
        // If it's an auto-stop (midnight or suspend), don't trigger the manual stop flow 
        // that shows the modal, as the backend already marks it as pending.
        if (reason === 'manual') {
            controller.stop();
        } else {
            controller.performStop();
        }
    } else if (isRunning && controller.state === 'IDLE') {
        controller.state = 'ACTIVE';
        controller.startSessionTimer();
        updateStateUI('ACTIVE');
    }
});

// Auto-break handling
window.electronAPI.onMonitoringStateAuto((autoState) => {
    if (autoState === 'AUTO_BREAK') {
        controller.state = 'AUTO_BREAK';
        controller.syncSession().then(() => controller.notifyUI());
        if (typeof updateStateUI === 'function') updateStateUI('AUTO_BREAK');
        if (breakModal) breakModal.classList.add('active');
    }
});

window.electronAPI.onMidnightAutoStop(() => {
    // Monitoring is already stopped in main.js
    controller.state = 'IDLE';
    controller.stopSessionTimer();
    controller.stopBreakTimer();
    controller.stopMeetingTimer();
    updateStateUI('IDLE');

    alert('Monitoring has been automatically stopped because it is midnight. Please start again if you are still working.');
});

if (modalResumeBtn) {
    modalResumeBtn.addEventListener('click', () => {
        controller.resume();
        if (breakModal) breakModal.classList.remove('active');
    });
}

// Initial state check
async function init() {
    const user = await window.electronAPI.getCurrentUser();
    if (user) {
        if (userName) userName.innerText = `${user.firstName} ${user.lastName}`;
        if (userEmail) userEmail.innerText = user.email;
        if (avatarCircle && user.firstName) {
            avatarCircle.innerText = user.firstName.charAt(0).toUpperCase();
        }
        // Store assigned projects for the stop-modal
        controller.assignedProjects = user.assignedProjects || [];
    }

    const backendState = await window.electronAPI.getMonitoringState();
    if (backendState && backendState !== 'IDLE' && backendState !== false) {
        controller.state = backendState === true ? 'ACTIVE' : backendState;
        await controller.syncSession();
        updateStateUI(controller.state);

        if (controller.state === 'AUTO_BREAK' && breakModal) {
            breakModal.classList.add('active');
        }
    } else {
        updateStateUI('IDLE');
        // Pending updates will be checked when user clicks START
    }
}

init();

async function displayVersion() {
    const version = await window.electronAPI.getAppVersion();
    const versionEl = document.getElementById('app-version');
    if (versionEl) {
        versionEl.innerText = `TrackDesk v${version}`;
    }
}

displayVersion();

// App Auto-Update Modal
(function initUpdateUI() {
    const updateModal = document.getElementById('update-modal');
    const updateTitle = document.getElementById('update-title');
    const updateText = document.getElementById('update-text');
    const progressWrap = document.getElementById('update-progress-wrap');
    const progressBar = document.getElementById('update-progress-bar');
    const restartBtn = document.getElementById('update-restart-btn');
    const laterBtn = document.getElementById('update-later-btn');
    if (!updateModal || !window.electronAPI || !window.electronAPI.onUpdateStatus) return;

    let dismissedVersion = null;

    function handleUpdateState(state) {
        if (!state || state.status === 'idle') return;
        if (dismissedVersion && state.version === dismissedVersion && state.status !== 'downloaded') return;
        if (dismissedVersion === state.version && state.status === 'downloaded') return;

        const ver = state.version ? `v${state.version}` : 'new version';
        if (state.status === 'downloading') {
            updateTitle.innerText = 'Downloading Update';
            updateText.innerText = `Downloading TrackDesk ${ver} (${state.percent || 0}%)...`;
            progressWrap.classList.remove('hidden');
            progressBar.style.width = `${state.percent || 0}%`;
            restartBtn.classList.add('hidden');
            updateModal.classList.add('active');
        } else if (state.status === 'downloaded') {
            updateTitle.innerText = 'Update Ready';
            updateText.innerText = `TrackDesk ${ver} has been downloaded. Restart to apply the update.`;
            progressWrap.classList.add('hidden');
            restartBtn.classList.remove('hidden');
            updateModal.classList.add('active');
        }
    }

    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            restartBtn.disabled = true;
            restartBtn.innerText = 'Restarting...';
            window.electronAPI.installUpdate();
        });
    }

    if (laterBtn) {
        laterBtn.addEventListener('click', async () => {
            const current = await window.electronAPI.getUpdateState();
            if (current && current.version) dismissedVersion = current.version;
            updateModal.classList.remove('active');
        });
    }

    window.electronAPI.onUpdateStatus(handleUpdateState);
    window.electronAPI.getUpdateState().then(handleUpdateState);
})();
