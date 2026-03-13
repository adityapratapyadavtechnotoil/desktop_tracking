const cloudinary = require('cloudinary').v2;
const fs = require('fs-extra');
const logger = require('./logger');

// Hardcoded Cloudinary Credentials for Portable Build
const CLOUDINARY_CONFIG = {
    cloud_name: 'dhmcdc7cr',
    api_key: '238193976576222',
    api_secret: '1hIvPgbsiLbLY69o-uLsyxEp9ck'
};

function initializeCloudinary() {
    try {
        cloudinary.config(CLOUDINARY_CONFIG);
        console.log('[CLOUDINARY] Service initialized with hardcoded credentials.');
        logger.info('Cloudinary initialized.');
    } catch (err) {
        console.error('[CLOUDINARY] Initialization failed:', err.message);
        logger.error(`Cloudinary init failed: ${err.message}`);
    }
}

async function uploadToCloudinary(filePath, userId) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const folder = `user_${userId}/${year}/${month}/${day}`;
    const publicId = `screenshot_${Date.now()}`;

    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
        try {
            attempts++;
            const result = await cloudinary.uploader.upload(filePath, {
                folder: folder,
                public_id: publicId,
                resource_type: 'image',
                quality: 30,            // Force low quality for extreme compression
                fetch_format: 'auto',   // Modern formats like WebP/AVIF
                width: 800,             // Scale down to 800px width
                crop: 'limit',          // Only scale down if larger
                flags: 'lossy'          // Aggressive lossy compression
            });

            logger.info(`Uploaded to Cloudinary: ${result.secure_url}`);

            // Delete local file after success
            await fs.remove(filePath);
            logger.info(`Local file deleted: ${filePath}`);

            return result;
        } catch (err) {
            logger.error(`Upload attempt ${attempts} failed: ${err.message}`);
            if (attempts === maxAttempts) {
                logger.error(`Max retries reached. Upload failed.`);
                throw err;
            }
            // Wait a bit before retry
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

module.exports = { uploadToCloudinary, initializeCloudinary };
