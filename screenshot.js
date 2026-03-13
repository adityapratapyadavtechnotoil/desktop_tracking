const screenshotDesktop = require('screenshot-desktop');
const { desktopCapturer, screen } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const logger = require('./logger');

async function captureScreenshot() {
    try {
        const timestamp = Date.now();
        const filename = `screenshot_${timestamp}.jpg`;
        const tempPath = path.join(os.tmpdir(), filename);

        // desktopCapturer is more reliable and avoids spawning shell commands (fixes ENOENT on Windows)
        if (process.platform === 'darwin' || process.platform === 'win32') {
            logger.info(`Using desktopCapturer for ${process.platform} screenshot...`);
            const sources = await desktopCapturer.getSources({
                types: ['screen'],
                thumbnailSize: screen.getPrimaryDisplay().bounds
            });

            if (sources.length > 0) {
                const primarySource = sources[0];
                const buffer = primarySource.thumbnail.toJPEG(80);

                if (!buffer || buffer.length === 0) {
                    const errorMsg = `Screenshot buffer is empty. On macOS, this usually means 'Screen Recording' permission is missing in System Settings.`;
                    logger.error(errorMsg);
                    throw new Error(errorMsg);
                }

                fs.writeFileSync(tempPath, buffer);
                logger.info(`Screenshot captured via desktopCapturer: ${tempPath} (${buffer.length} bytes)`);
                return tempPath;
            }
        }

        // Fallback for other platforms (e.g., Linux)
        logger.info('Falling back to screenshot-desktop...');
        await screenshotDesktop({ filename: tempPath });
        logger.info(`Screenshot captured via screenshot-desktop: ${tempPath}`);
        return tempPath;
    } catch (err) {
        logger.error(`Failed to capture screenshot: ${err.message}`);
        throw err;
    }
}

module.exports = { captureScreenshot };
