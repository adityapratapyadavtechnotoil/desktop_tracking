// autoStopCron.js
const cron = require('node-cron');
const sessionManager = require('./services/sessionManager');
const { stopMonitoring } = require('./scheduler');

async function autoStopActiveSession() {
    const session = await sessionManager.getRawSession();
    if (!session) {
        console.log('[AutoStopCron] No session file for today.');
        return;
    }
    if (session.monitoringState === 'ACTIVE') {
        session.monitoringState = 'STOPPED';
        session.stopReason = 'AUTO_MIDNIGHT_STOP';
        session.projectUpdateRequired = true;
        await sessionManager.saveSession(session);
        // Clean up any running intervals
        stopMonitoring();
        console.log('[AutoStopCron] Active session stopped at midnight.');
    } else {
        console.log('[AutoStopCron] No active session to stop.');
    }
}

// Schedule to run every day at 00:00 (midnight)
cron.schedule('0 0 * * *', () => {
    console.log('[AutoStopCron] Running midnight job...');
    autoStopActiveSession().catch(err => console.error('[AutoStopCron] Error:', err));
});

module.exports = { autoStopActiveSession };

process.stdin.resume();
