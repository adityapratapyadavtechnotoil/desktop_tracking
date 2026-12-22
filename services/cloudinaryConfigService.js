const { app } = require('electron');
const logger = require('../logger');

/**
 * Fetches Cloudinary credentials dynamically from the Next.js backend API
 * using the persistent tenantId.
 * @returns {Promise<object>} Standard API response object
 */

async function fetchCloudinaryCredentials() {
    try {
        const storage = require('./storageService');
        const tenantData = await storage.load('tenant.json');
        let tenantId = tenantData?.tenantId;

        if (!tenantId) {
            logger.info('Cloudinary Settings Fetcher: tenantId not found in tenant.json. Attempting fallback to sessionManager...');
            const sessionManager = require('./sessionManager');
            if (!sessionManager.state || !sessionManager.state.userData) {
                await sessionManager.getRawSession();
            }
            tenantId = sessionManager.state?.userData?.tenantId;
        }

        if (!tenantId) {
            logger.warn('Cloudinary Settings Fetcher: No tenantId found.');
            return { success: false, message: 'No tenantId found' };
        }

        logger.info(`Cloudinary Settings Fetcher: Fetching credentials for tenantId: ${tenantId}`);
        const trackerVersion = app && typeof app.getVersion === 'function' ? app.getVersion() : '';
        const headers = trackerVersion ? { 'x-tracker-version': trackerVersion } : {};
        const response = await fetch(`https://office-time-tracking-zfzf.vercel.app/api/settings/cloudinaryforApp?tenantId=${tenantId}`, { headers });

        if (!response.ok) {
            throw new Error(`Failed to fetch Cloudinary credentials: Status ${response.status}`);
        }

        const result = await response.json();
        return result;
    } catch (err) {
        logger.error(`Cloudinary Settings Fetcher error: ${err.message}`);
        return { success: false, error: err.message };
    }
}

module.exports = { fetchCloudinaryCredentials };
