const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function getLogFile() {
    try {
        // Use userData folder for writable logs in packaged apps.
        const logDir = app && app.getPath ? app.getPath('userData') : process.cwd();
        return path.join(logDir, 'logs.txt');
    } catch (e) {
        return path.join(process.cwd(), 'logs.txt');
    }
}

function writeLog(message) {
    const timestamp = new Date().toISOString();
    const formattedMessage = `[${timestamp}] ${message}\n`;
    console.log(formattedMessage.trim());
    try {
        const logFile = getLogFile();
        fs.appendFileSync(logFile, formattedMessage);
    } catch (err) {
        console.error('Failed to write to log file:', err.message);
    }
}

module.exports = {
    info: (msg) => writeLog(`INFO: ${msg}`),
    error: (msg) => writeLog(`ERROR: ${msg}`),
    warn: (msg) => writeLog(`WARN: ${msg}`),
    getLogFilePath: () => getLogFile()
};
