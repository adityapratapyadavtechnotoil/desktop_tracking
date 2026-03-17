const MonitoringState = {
    IDLE: "IDLE",
    ACTIVE: "ACTIVE",
    ON_BREAK: "ON_BREAK",
    IN_MEETING: "IN_MEETING",
    AUTO_BREAK: "AUTO_BREAK"
};

class MonitoringController {
    constructor() {
        this.state = MonitoringState.IDLE;
        this.sessionSeconds = 0;
        this.breakSeconds = 0;
        this.autoBreakSeconds = 0;
        this.meetingSeconds = 0;
        this.assignedProjects = [];

        this.sessionTimerInterval = null;
        this.breakTimerInterval = null;
        this.meetingTimerInterval = null;

        // Callbacks for UI updates
        this.onStateChange = null;
        this.onTimerUpdate = null;
    }

    // Initialization
    init(callbacks) {
        this.onStateChange = callbacks.onStateChange;
        this.onTimerUpdate = callbacks.onTimerUpdate;
    }

    // State Transitions
    async start() {
        if (this.state !== MonitoringState.IDLE) return;

        try {
            const success = await window.electronAPI.startMonitoring();
            if (success) {
                this.state = MonitoringState.ACTIVE;
                await this.syncSession();
                this.notifyUI();
            }
        } catch (error) {
            console.error("Failed to start monitoring:", error);
        }
    }

    async break(type = 'break') {
        if (this.state !== MonitoringState.ACTIVE) return;

        try {
            await window.electronAPI.pauseMonitoring(type);
            this.state = (type === 'auto_break' ? MonitoringState.AUTO_BREAK : MonitoringState.ON_BREAK);
            this.startBreakTimer(null, 0, this.state); // null start time will use now, but we backdate in main.js
            this.notifyUI();
        } catch (error) {
            console.error("Failed to go on break:", error);
        }
    }

    async meeting() {
        if (this.state !== MonitoringState.ACTIVE) return;

        try {
            await window.electronAPI.startMeeting();
            this.state = MonitoringState.IN_MEETING;
            this.startMeetingTimer();
            this.notifyUI();
        } catch (error) {
            console.error("Failed to start meeting:", error);
        }
    }

    async resume() {
        if (this.state !== MonitoringState.ON_BREAK && this.state !== MonitoringState.IN_MEETING && this.state !== MonitoringState.AUTO_BREAK) return;

        try {
            const success = await window.electronAPI.startMonitoring();
            if (success) {
                this.state = MonitoringState.ACTIVE;
                this.stopBreakTimer();
                this.stopMeetingTimer();
                this.notifyUI();
            }
        } catch (error) {
            console.error("Failed to resume monitoring:", error);
        }
    }

    async stop() {
        if (this.state === MonitoringState.IDLE) return;

        // If user has assigned projects, show the modal first
        if (this.assignedProjects && this.assignedProjects.length > 0) {
            window.StopMonitoringModal.show(this.assignedProjects, {
                onSubmit: (projectData) => this.submitStopWithProjects(projectData),
                onCancel: () => console.log("Stop monitoring cancelled by user")
            });
            return;
        }

        // Default stop if no projects
        this.performStop();
    }

    async submitStopWithProjects(projectData) {
        try {
            await window.electronAPI.stopMonitoring(projectData);
            this.performStop();
            alert("Monitoring stopped successfully and updates submitted.");
        } catch (error) {
            console.error("Failed to stop monitoring with updates:", error);
            alert("Failed to submit updates. Please try again.");
        }
    }

    async performStop() {
        try {
            if (this.assignedProjects.length === 0) {
                await window.electronAPI.stopMonitoring();
            }

            this.state = MonitoringState.IDLE;
            this.stopSessionTimer();
            this.stopBreakTimer();
            this.stopMeetingTimer();
            this.sessionSeconds = 0;
            this.breakSeconds = 0;
            this.meetingSeconds = 0;
            this.notifyUI();
        } catch (error) {
            console.error("Internal performStop error:", error);
        }
    }

    // Timer Logic
    async syncSession() {
        try {
            const stats = await window.electronAPI.getSessionStats();
            if (stats) {
                const now = Date.now();

                // Calculate session seconds
                if (stats.sessionStartTime) {
                    this.sessionSeconds = Math.max(0, Math.floor((now - stats.sessionStartTime) / 1000));
                    this.startSessionTimer(stats.sessionStartTime);
                } else {
                    this.sessionSeconds = 0;
                    this.stopSessionTimer();
                }

                // Calculate break seconds
                this.breakSeconds = stats.breakSeconds || 0;
                this.autoBreakSeconds = stats.autoBreakSeconds || 0;

                if (stats.breakStartTime) {
                    const currentDuration = Math.max(0, Math.floor((now - stats.breakStartTime) / 1000));
                    if (stats.status === 'AUTO_BREAK') {
                        this.autoBreakSeconds += currentDuration;
                    } else {
                        this.breakSeconds += currentDuration;
                    }
                    this.startBreakTimer(stats.breakStartTime, stats.status === 'AUTO_BREAK' ? (stats.autoBreakSeconds || 0) : (stats.breakSeconds || 0), stats.status);
                } else {
                    this.stopBreakTimer();
                }

                // Calculate meeting seconds
                this.meetingSeconds = stats.meetingSeconds || 0;
                if (stats.meetingStartTime) {
                    this.meetingSeconds += Math.max(0, Math.floor((now - stats.meetingStartTime) / 1000));
                    this.startMeetingTimer(stats.meetingStartTime, stats.meetingSeconds || 0);
                } else {
                    this.stopMeetingTimer();
                }
            }
        } catch (error) {
            console.error("Failed to sync session stats:", error);
        }
    }

    startSessionTimer(startTime) {
        this.stopSessionTimer();
        const start = startTime || Date.now();
        this.sessionTimerInterval = setInterval(() => {
            this.sessionSeconds = Math.floor((Date.now() - start) / 1000);
            this.notifyTimerUpdate();
        }, 1000);
    }

    stopSessionTimer() {
        if (this.sessionTimerInterval) {
            clearInterval(this.sessionTimerInterval);
            this.sessionTimerInterval = null;
        }
    }

    startBreakTimer(startTime, accumulated = 0, status = 'ON_BREAK') {
        this.stopBreakTimer();
        const start = startTime || Date.now();
        this.breakTimerInterval = setInterval(() => {
            const current = accumulated + Math.floor((Date.now() - start) / 1000);
            if (status === 'AUTO_BREAK') {
                this.autoBreakSeconds = current;
            } else {
                this.breakSeconds = current;
            }
            this.notifyTimerUpdate();
        }, 1000);
    }

    stopBreakTimer() {
        if (this.breakTimerInterval) {
            clearInterval(this.breakTimerInterval);
            this.breakTimerInterval = null;
        }
    }

    startMeetingTimer(startTime, accumulated = 0) {
        this.stopMeetingTimer();
        const start = startTime || Date.now();
        this.meetingTimerInterval = setInterval(() => {
            this.meetingSeconds = accumulated + Math.floor((Date.now() - start) / 1000);
            this.notifyTimerUpdate();
        }, 1000);
    }

    stopMeetingTimer() {
        if (this.meetingTimerInterval) {
            clearInterval(this.meetingTimerInterval);
            this.meetingTimerInterval = null;
        }
    }

    // Utilities
    notifyUI() {
        if (this.onStateChange) {
            this.onStateChange(this.state);
        }
        this.notifyTimerUpdate();
    }

    notifyTimerUpdate() {
        if (this.onTimerUpdate) {
            this.onTimerUpdate({
                sessionTime: this.formatTime(this.sessionSeconds),
                breakTime: this.formatTime(this.breakSeconds),
                autoBreakTime: this.formatTime(this.autoBreakSeconds),
                meetingTime: this.formatTime(this.meetingSeconds),
                state: this.state
            });
        }
    }

    formatTime(seconds) {
        if (typeof seconds !== 'number' || isNaN(seconds) || seconds < 0) {
            return "00:00:00";
        }
        const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
        const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${h}:${m}:${s}`;
    }
}

// Export as a singleton or factory
window.MonitoringController = new MonitoringController();
