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
    if (session.monitoringState && session.monitoringState !== 'IDLE' && session.monitoringState !== 'STOPPED') {
        const now = Date.now();
        const sessionSeconds = session.sessionStartTime ? Math.floor((now - session.sessionStartTime) / 1000) : 0;
        const breakSeconds = (session.accumulatedBreakSeconds || 0) + (session.accumulatedAutoBreakSeconds || 0);
        const meetingSeconds = (session.accumulatedMeetingSeconds || 0);

        // Calculate work time
        const workSeconds = sessionSeconds - breakSeconds - meetingSeconds;
        const hasSubstantialWork = workSeconds > 60;

        session.monitoringState = 'STOPPED';
        session.stopReason = 'AUTO_MIDNIGHT_STOP';
        session.projectUpdateRequired = hasSubstantialWork;

        await sessionManager.saveSession(session);
        // Clean up any running intervals
        stopMonitoring();
        console.log(`[AutoStopCron] Session stopped at midnight. WorkSeconds: ${workSeconds}. RequiredUpdate: ${hasSubstantialWork}`);
    } else {
        console.log('[AutoStopCron] No active/break session to stop.');
    }
}

// Schedule to run every day at 00:00 (midnight)
cron.schedule('0 0 * * *', () => {
    console.log('[AutoStopCron] Running midnight job...');
    autoStopActiveSession().catch(err => console.error('[AutoStopCron] Error:', err));
});

module.exports = { autoStopActiveSession };

process.stdin.resume();
