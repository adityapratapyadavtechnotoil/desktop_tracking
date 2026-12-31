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
        this.pendingSessionId = null; // Store ID of session requiring update
        this.pendingDate = null; // Store date of pending session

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

        // Check for pending updates before starting
        const pendingResult = await window.electronAPI.checkPendingUpdates();

        if (pendingResult.success && pendingResult.hasPending) {
            // Extract first pending session with projects
            const pendingData = pendingResult.data.pendingUpdates[0];
            this.pendingSessionId = pendingData._id;
            this.pendingDate = pendingData.date;

            const projects = pendingData.assignProjects || [];
            if (projects.length > 0) {
                // Format projects with date info for modal
                const projectsWithDate = projects.map(p => ({
                    id: p.id,
                    name: p.name,
                    date: pendingData.date  // Add the date to each project
                }));

                window.StopMonitoringModal.show(projectsWithDate, {
                    title: `Previous Session Updates Required (${pendingData.date})`,
                    isMandatory: true,
                    onSubmit: (projectData) => this.submitPendingUpdatesOnly(projectData),
                    onCancel: () => console.log("Start monitoring blocked by pending updates")
                });
                return;
            }
        }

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
            const stats = await window.electronAPI.getSessionStats();
            const accumulated = (type === 'auto_break' ? (stats.accumulatedAutoBreakSeconds || 0) : (stats.accumulatedBreakSeconds || 0));
            this.startBreakTimer(stats.breakStartTime, accumulated, this.state);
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
            this.stopBreakTimer();
            this.startMeetingTimer(Date.now(), this.meetingSeconds);
            this.notifyUI();
        } catch (error) {
            console.error("Failed to start meeting:", error);
        }
    }

    async resume() {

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

    async stop(options = {}) {
        const logoutAfterStop = Boolean(options && options.logoutAfterStop);
        if (this.state === MonitoringState.IDLE) {
            if (logoutAfterStop) {
                window.electronAPI.logout();
            }
            return;
        }

        try {
            // Fetch all projects for the stop modal
            const projectsResult = await window.electronAPI.getAllProjects();

            // Fallback to locally assigned projects if API fails or returns no projects
            let projects = [];
            if (projectsResult && projectsResult.success && projectsResult.projects && projectsResult.projects.length > 0) {
                projects = projectsResult.projects;
            } else if (this.assignedProjects && this.assignedProjects.length > 0) {
                projects = this.assignedProjects;
            } else {
                // Ensure the work update form still appears even if no projects were returned
                projects = [{ id: 'other', name: 'OTHER' }];
            }

            // Show stop modal with work update form
            window.StopMonitoringModal.show(projects, {
                title: logoutAfterStop ? "Project Work Update (Sign Out)" : "Project Work Update",
                submitText: logoutAfterStop ? "Submit, Stop & Sign Out" : "Submit & Stop",
                isMandatory: false,
                allowSkip: false,
                onSubmit: (projectData) => this.submitStopWithProjects(projectData, logoutAfterStop),
                onSkip: () => this.performStopWithoutUpdate(),
                onCancel: () => { /* Abort stop/logout and keep current session running */ }
            });
        } catch (error) {
            console.error("Failed to stop monitoring:", error);
            // Fallback: stop without modal only on unexpected error
            await window.electronAPI.stopMonitoring();
            this.performStop();
            if (logoutAfterStop) {
                window.electronAPI.logout();
            }
        }
    }

    async submitStopWithProjects(projectData, logoutAfterStop = false) {
        try {
            // Hide modal first
            window.StopMonitoringModal.hide();

            // Submit projects to employee-monitor API via stopMonitoring (saves to MongoDB)
            await window.electronAPI.stopMonitoring(projectData);
            this.performStop();

            if (logoutAfterStop) {
                window.electronAPI.logout();
            } else {
                alert("Monitoring stopped and updates submitted successfully.");
            }
        } catch (error) {
            console.error("Failed to stop monitoring with updates:", error);
            alert(`Error: ${error.message}`);
        }
    }

    async performStopWithoutUpdate() {
        try {
            // Hide modal first
            window.StopMonitoringModal.hide();

            // User cancelled update - stop without submitting projects
            await window.electronAPI.stopMonitoring();
            this.performStop();
        } catch (error) {
            console.error("Failed to stop monitoring:", error);
        }
    }

    async submitPendingUpdatesOnly(projectData) {
        try {
            const result = await window.electronAPI.submitPendingUpdates({
                _id: this.pendingSessionId,
                date: this.pendingDate,  // Include the date for which we're submitting updates
                projects: projectData
            });

            if (result.success) {
                // Clear pending state
                this.pendingSessionId = null;
                this.pendingDate = null;

                // Check if there are more pending records
                const pendingResult = await window.electronAPI.checkPendingUpdates();

                if (pendingResult.success && pendingResult.hasPending) {
                    // More pending records exist - show the next one (recursively calls start)
                    console.log(`Previous updates submitted. Found ${pendingResult.data.count} more pending records...`);
                    await this.start();
                } else {
                    // No more pending records - all done!
                    alert("All pending updates submitted successfully. Starting monitoring now...");

                    // Now start monitoring after all pending updates are resolved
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
            } else {
                throw new Error(result.error || "Failed to submit updates");
            }
        } catch (error) {
            console.error("Failed to submit pending updates:", error);
            alert(`Error: ${error.message}. Please try again.`);
        }
    }

    async performStop() {
        try {
            // internalStopMonitoring will be called in main via stopMonitoring
            // but we ensure local state is cleared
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
                this.breakSeconds = stats.accumulatedBreakSeconds || 0;
                this.autoBreakSeconds = stats.accumulatedAutoBreakSeconds || 0;

                if (stats.breakStartTime) {
                    const currentDuration = Math.max(0, Math.floor((now - stats.breakStartTime) / 1000));
                    if (stats.status === 'AUTO_BREAK') {
                        this.autoBreakSeconds += currentDuration;
                    } else {
                        this.breakSeconds += currentDuration;
                    }
                    this.startBreakTimer(stats.breakStartTime, stats.status === 'AUTO_BREAK' ? (stats.accumulatedAutoBreakSeconds || 0) : (stats.accumulatedBreakSeconds || 0), stats.status);
                } else {
                    this.stopBreakTimer();
                }

                // Calculate meeting seconds
                this.meetingSeconds = stats.accumulatedMeetingSeconds || 0;
                if (stats.meetingStartTime) {
                    this.startMeetingTimer(stats.meetingStartTime, this.meetingSeconds);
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
