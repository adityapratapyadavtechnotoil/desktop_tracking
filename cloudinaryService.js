const cloudinary = require('cloudinary').v2;
const fs = require('fs-extra');
const sharp = require('sharp');
const crypto = require('crypto');
const path = require('path');
const storage = require('./services/storageService');
const logger = require('./logger');
const { fetchCloudinaryCredentials } = require('./services/cloudinaryConfigService');

// Environment variables are loaded dynamically from the API, dotenv is no longer required.

/*
// Old static configuration (env based)
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});
*/

const CACHE_FILENAME = 'cloudinary_cache.json';
let dedupeCache = {};
let cloudinaryInitPromise = null;

/*
// Old initializeCloudinary (sync env-based)
async function initializeCloudinary() {
    try {
        // Load deduplication cache
        const savedCache = await storage.load(CACHE_FILENAME);
        if (savedCache) {
            dedupeCache = savedCache;
            logger.info(`Cloudinary: Loaded dedupe cache with ${Object.keys(dedupeCache).length} entries.`);
        }
        logger.info('Cloudinary initialized.');
    } catch (err) {
        logger.error(`Cloudinary init failed: ${err.message}`);
    }
}
*/

function initializeCloudinary() {
    if (cloudinaryInitPromise) return cloudinaryInitPromise;

    cloudinaryInitPromise = (async () => {
        try {
            // Load deduplication cache
            const savedCache = await storage.load(CACHE_FILENAME);
            if (savedCache) {
                dedupeCache = savedCache;
                logger.info(`Cloudinary: Loaded dedupe cache with ${Object.keys(dedupeCache).length} entries.`);
            }

            // Fetch Cloudinary credentials from the separate config service
            const result = await fetchCloudinaryCredentials();

            if (!result || !result.success || !result.data) {
                logger.warn(`Cloudinary Init: Could not retrieve credentials. Response: ${JSON.stringify(result)}`);
                cloudinaryInitPromise = null;
                return;
            }

            const { cloudName, apiKey, apiSecret } = result.data;
            cloudinary.config({
                cloud_name: cloudName,
                api_key: apiKey,
                api_secret: apiSecret
            });
            logger.info('Cloudinary credentials fetched and configured successfully.');
        } catch (err) {
            logger.error(`Cloudinary init failed: ${err.message}`);
            cloudinaryInitPromise = null;
        }
    })();

    return cloudinaryInitPromise;
}

/**
 * Calculates MD5 hash of a buffer for deduplication
 */
function getBufferHash(buffer) {
    return crypto.createHash('md5').update(buffer).digest('hex');
}



async function uploadToCloudinary(filePath, userId) {
    // Old: if (Object.keys(dedupeCache).length === 0) await initializeCloudinary();
    await initializeCloudinary();

    try {
        // READ FILE INTO BUFFER IMMEDIATELY (EPERM Fix)
        const fileBuffer = await fs.readFile(filePath);
        const fileHash = getBufferHash(fileBuffer);

        // SILENT DEDUPLICATION LAYER
        if (dedupeCache[fileHash]) {
            logger.info(`Cloudinary Dedupe Hit: Reusing existing asset for hash ${fileHash}`);

            // Delete local file even on cache hit as it's no longer needed
            try { await fs.remove(filePath); } catch (e) { }

            return dedupeCache[fileHash];
        }

        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const folder = `user_${userId}/${year}/${month}/${day}`;
        const fileName = `screenshot_${Date.now()}`;

        // LOCAL COMPRESSION LAYER
        // Resize to 1280px wide and use 50% quality JPEG
        // Using fileBuffer instead of filePath to avoid file locks
        const compressedBuffer = await sharp(fileBuffer)
            .resize({ width: 1280, withoutEnlargement: true })
            .jpeg({ quality: 50, progressive: true })
            .toBuffer();

        return new Promise((resolve, reject) => {
            let settled = false;
            const timeoutMs = 45000;
            let uploadStream = null;

            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                logger.error(`Cloudinary upload timed out after ${timeoutMs}ms.`);
                try {
                    if (uploadStream && typeof uploadStream.destroy === 'function') {
                        uploadStream.destroy(new Error('Cloudinary upload timeout'));
                    }
                } catch (e) { }
                reject(new Error(`Cloudinary upload timed out after ${timeoutMs}ms`));
            }, timeoutMs);

            uploadStream = cloudinary.uploader.upload_stream(
                {
                    folder: folder,
                    public_id: fileName,
                    resource_type: 'image',
                    tags: ['tracker_screenshot', `user_${userId}`]
                },
                async (error, result) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);

                    if (error) {
                        logger.error(`Cloudinary upload failed: ${error.message}`);
                        return reject(error);
                    }

                    logger.info(`Uploaded to Cloudinary: ${result.secure_url} (Size: ${Math.round(result.bytes / 1024)} KB)`);

                    const responseData = {
                        secure_url: result.secure_url,
                        public_id: result.public_id,
                        version: result.version
                    };

                    // Update cache and persist
                    dedupeCache[fileHash] = responseData;
                    await storage.save(CACHE_FILENAME, dedupeCache);

                    // Delete local file after success
                    try {
                        await fs.remove(filePath);
                        logger.info(`Local file deleted: ${filePath}`);
                    } catch (cleanupErr) {
                        logger.warn(`Failed to delete local file ${filePath}: ${cleanupErr.message}`);
                    }

                    resolve(responseData);
                }
            );

            uploadStream.on('error', (streamErr) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                logger.error(`Cloudinary stream error: ${streamErr.message}`);
                reject(streamErr);
            });

            uploadStream.end(compressedBuffer);
        });
    } catch (err) {
        logger.error(`Cloudinary processing failed: ${err.message}`);
        throw err;
    }
}

/**
 * Cleanup Strategy: Deletes assets older than X days.
 */
async function cleanupOldAssetsCloudinary(days = 30) {
    try {
        const timestamp = new Date();
        timestamp.setDate(timestamp.getDate() - days);
        const dateString = timestamp.toISOString().split('T')[0];

        logger.info(`Cloudinary: Starting cleanup for assets older than ${days} days...`);

        // This is a complex operation with Cloudinary API, typically requires Admin API.
        // For simplicity, we'll log it as a placeholder or implement basic search.
        const result = await cloudinary.search
            .expression(`tags:tracker_screenshot AND created_at<${dateString}`)
            .max_results(100)
            .execute();

        if (result.resources && result.resources.length > 0) {
            const publicIds = result.resources.map(file => file.public_id);
            await cloudinary.api.delete_resources(publicIds);
            logger.info(`Cloudinary Cleanup: Removed ${publicIds.length} old assets.`);
            return publicIds.length;
        }

        logger.info('Cloudinary Cleanup: No old assets found.');
        return 0;
    } catch (err) {
        logger.error(`Cloudinary Cleanup failed: ${err.message}`);
        return 0;
    }
}

module.exports = { uploadToCloudinary, initializeCloudinary, cleanupOldAssetsCloudinary };
