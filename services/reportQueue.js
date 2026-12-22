const storage = require('./storageService');
const logger = require('../logger');
const fs = require('fs-extra');

class ReportQueue {
    constructor() {
        this.FILENAME = 'report_queue.json';
        this.isProcessing = false;
        this.queue = [];
    }

    async init() {
        this.queue = await storage.load(this.FILENAME, []);
        logger.info(`ReportQueue: Loaded ${this.queue.length} pending reports from storage.`);
    }

    async enqueue(payload) {
        this.queue.push({
            ...payload,
            queuedAt: new Date().toISOString()
        });
        await storage.save(this.FILENAME, this.queue);
        logger.info(`ReportQueue: Report enqueued. Total pending: ${this.queue.length}`);
    }

    async processQueue(sendReportFn, uploadImageFn) {
        if (this.isProcessing || this.queue.length === 0) return;
        this.isProcessing = true;

        logger.info(`ReportQueue: Starting to process ${this.queue.length} queued reports...`);
        const remainingQueue = [];

        for (const item of this.queue) {
            try {
                let currentPayload = { ...item };

                // If there's a local image path that needs uploading
                if (currentPayload.localImagePath && (!currentPayload.imageUrl || currentPayload.imageUrl === 'N/A')) {
                    if (await fs.pathExists(currentPayload.localImagePath)) {
                        logger.info(`ReportQueue: Retrying image upload for ${currentPayload.localImagePath}`);
                        const uploadResult = await uploadImageFn(currentPayload.localImagePath, currentPayload.userId);
                        currentPayload.imageUrl = uploadResult.secure_url;
                        // Successfully uploaded, we can delete the local temp file after sending report
                    } else {
                        logger.warn(`ReportQueue: Local image file missing: ${currentPayload.localImagePath}`);
                        currentPayload.imageUrl = 'N/A';
                    }
                }

                const success = await sendReportFn(currentPayload);
                if (success) {
                    logger.info(`ReportQueue: Successfully sent queued report from ${item.queuedAt}`);
                    // Cleanup local image if it was a retry
                    if (currentPayload.localImagePath && await fs.pathExists(currentPayload.localImagePath)) {
                        await fs.remove(currentPayload.localImagePath);
                    }
                } else {
                    remainingQueue.push(item); // Keep in queue for next interval
                }
            } catch (err) {
                logger.error(`ReportQueue: Failed to process item: ${err.message}`);
                remainingQueue.push(item);
            }
        }

        this.queue = remainingQueue;
        await storage.save(this.FILENAME, this.queue);
        this.isProcessing = false;
        logger.info(`ReportQueue: Finished processing. ${this.queue.length} reports still pending.`);
    }

    async clearQueue() {
        this.queue = [];
        await storage.save(this.FILENAME, this.queue);
        logger.info('ReportQueue: Cleared pending report queue.');
    }
}

module.exports = new ReportQueue();
