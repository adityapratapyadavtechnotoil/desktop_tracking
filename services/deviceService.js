const crypto = require('crypto');
const storage = require('./storageService');
const logger = require('../logger');

const DEVICE_FILENAME = 'device.json';

class DeviceService {
    constructor() {
        this.deviceId = null;
    }

    async getDeviceId() {
        if (this.deviceId) return this.deviceId;

        const saved = await storage.load(DEVICE_FILENAME);
        if (saved && saved.deviceId) {
            this.deviceId = saved.deviceId;
            return this.deviceId;
        }

        this.deviceId = crypto.randomUUID();
        await storage.save(DEVICE_FILENAME, { deviceId: this.deviceId });
        logger.info(`DeviceService: Generated new deviceId: ${this.deviceId}`);
        return this.deviceId;
    }
}

module.exports = new DeviceService();
