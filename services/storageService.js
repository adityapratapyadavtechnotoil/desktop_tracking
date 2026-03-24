const fs = require('fs-extra');
const path = require('path');
const { app } = require('electron');
const logger = require('../logger');

class StorageService {
    constructor() {
        if (app && app.getPath) {
            this.basePath = app.getPath('userData');
        } else {
            // Fallback for Node.js environment (e.g. cron job)
            const appName = 'electron-screenshot-uploader';
            if (process.platform === 'win32') {
                this.basePath = path.join(process.env.APPDATA, appName);
            } else if (process.platform === 'darwin') {
                this.basePath = path.join(process.env.HOME, 'Library', 'Application Support', appName);
            } else {
                this.basePath = path.join(process.env.HOME, '.config', appName);
            }
        }
    }

    async save(filename, data) {
        const filePath = path.join(this.basePath, filename);
        try {
            await fs.writeJson(filePath, data, { spaces: 2 });
            return true;
        } catch (err) {
            logger.error(`StorageService: Failed to save ${filename}: ${err.message}`);
            return false;
        }
    }

    async load(filename, defaultValue = null) {
        const filePath = path.join(this.basePath, filename);
        try {
            if (await fs.pathExists(filePath)) {
                return await fs.readJson(filePath);
            }
        } catch (err) {
            logger.error(`StorageService: Failed to load ${filename}: ${err.message}`);
        }
        return defaultValue;
    }

    async delete(filename) {
        const filePath = path.join(this.basePath, filename);
        try {
            if (await fs.pathExists(filePath)) {
                await fs.remove(filePath);
                return true;
            }
        } catch (err) {
            logger.error(`StorageService: Failed to delete ${filename}: ${err.message}`);
        }
        return false;
    }
}

module.exports = new StorageService();
