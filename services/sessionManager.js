const storage = require('./storageService');
const logger = require('../logger');

class SessionManager {
    constructor() {
        this.FILENAME = 'session_v2.json';
        this.state = {
            userId: null,
            userData: null,
            sessionStartTime: null,
            accumulatedBreakSeconds: 0,
            accumulatedAutoBreakSeconds: 0,
            breakStartTime: null,
            accumulatedMeetingSeconds: 0,
            meetingStartTime: null,
            monitoringState: 'IDLE',
            lastSavedDate: null
        };
    }

    async getRawSession() {
        const saved = await storage.load(this.FILENAME);
        const today = new Date().toISOString().split('T')[0];

        if (saved && saved.lastSavedDate === today && saved.userData) {
            this.state = saved;
            return this.state;
        }
        return null;
    }

    async loadSession(userId) {
        const saved = await this.getRawSession();

        if (saved && saved.userId === userId) {
            logger.info(`SessionManager: Restored session for ${userId}`);
            return this.state;
        }

        // Fresh Start if different user or different day
        this.state = this.getDefaultState(userId, this.state.userData);
        logger.info(`SessionManager: Starting fresh session for ${userId}`);
        return this.state;
    }

    getDefaultState(userId, userData = null) {
        return {
            userId,
            userData,
            sessionStartTime: null,
            accumulatedBreakSeconds: 0,
            accumulatedAutoBreakSeconds: 0,
            breakStartTime: null,
            accumulatedMeetingSeconds: 0,
            meetingStartTime: null,
            monitoringState: 'IDLE',
            lastSavedDate: new Date().toISOString().split('T')[0]
        };
    }

    async saveSession(currentState) {
        this.state = {
            ...this.state,
            ...currentState,
            lastSavedDate: new Date().toISOString().split('T')[0]
        };
        await storage.save(this.FILENAME, this.state);
    }

    async clearSession() {
        this.state = this.getDefaultState(null, null);
        await storage.delete(this.FILENAME);
    }
}

module.exports = new SessionManager();
