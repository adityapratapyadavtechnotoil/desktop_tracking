const fs = require('fs-extra');
const path = require('path');
const { app } = require('electron');
const logger = require('../logger');

class StorageService {
    constructor() {
        this.basePath = app && app.getPath ? app.getPath('userData') : process.cwd();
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
