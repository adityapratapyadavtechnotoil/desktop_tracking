const { systemPreferences, shell, dialog, app } = require('electron');
const logger = require('../logger');

class MacOSPermissionGuard {
    constructor() {
        this.isMac = process.platform === 'darwin';
    }

    /**
     * Checks if the app has Accessibility permissions.
     * @param {boolean} prompt If true, triggers a system prompt if permission is missing.
     * @returns {boolean}
     */
    checkAccessibility(prompt = false) {
        if (!this.isMac) return true;

        // systemPreferences.isTrustedAccessibilityClient(prompt)
        // If prompt is true, macOS will show its own "App would like to control this computer" dialog
        const hasPermission = systemPreferences.isTrustedAccessibilityClient(prompt);

        if (!hasPermission) {
            logger.warn('MacOSPermissionGuard: Accessibility permission is MISSING.');
        } else {
            logger.info('MacOSPermissionGuard: Accessibility permission is granted.');
        }

        return hasPermission;
    }

    /**
     * Guides the user to the Accessibility settings.
     */
    openAccessibilitySettings() {
        if (!this.isMac) return;
        shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }

    /**
     * Checks for Screen Recording permission (macOS 10.15+).
     * Uses desktopCapturer.getSources as a reliable check.
     */
    async checkScreenRecording() {
        if (!process.platform === 'darwin') return true;

        try {
            const { desktopCapturer } = require('electron');
            const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } });

            // If we have sources, check if any have a name (missing permission often results in empty names or no sources)
            // On newer macOS, getSources might return sources but with empty thumbnails or generic names.
            // A more reliable check is if we can get ANY source.
            const hasPermission = sources && sources.length > 0;

            if (!hasPermission) {
                logger.warn('MacOSPermissionGuard: Screen Recording permission is MISSING.');
            } else {
                logger.info('MacOSPermissionGuard: Screen Recording permission is granted.');
            }
            return hasPermission;
        } catch (err) {
            logger.error(`MacOSPermissionGuard: Screen Recording check failed: ${err.message}`);
            return false;
        }
    }

    /**
     * Guides the user to the Screen Recording settings.
     */
    openScreenRecordingSettings() {
        if (!this.isMac) return;
        shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    }

    /**
     * Runs a full permission audit and prompts the user if anything is missing.
     */
    async auditPermissions() {
        if (!this.isMac) return true;

        const hasAccessibility = this.checkAccessibility(false);
        const hasScreenRecording = await this.checkScreenRecording();

        if (!hasAccessibility || !hasScreenRecording) {
            const missing = [];
            if (!hasAccessibility) missing.push('Accessibility');
            if (!hasScreenRecording) missing.push('Screen Recording');

            const { response } = await dialog.showMessageBox({
                type: 'warning',
                title: 'Permissions Required',
                message: `TrackDesk requires ${missing.join(' and ')} permissions to function correctly on macOS.`,
                detail: `Without these permissions, the app cannot track active applications, idle time, or capture screenshots properly.\n\nIf you have already granted these permissions, please try toggling them OFF and ON again in System Settings, or restart the app.`,
                buttons: ['Open Settings', 'Later', 'Troubleshoot (Reset)'],
                defaultId: 0
            });

            if (response === 0) {
                if (!hasAccessibility) this.openAccessibilitySettings();
                else if (!hasScreenRecording) this.openScreenRecordingSettings();
                return false;
            } else if (response === 2) {
                const { spawn } = require('child_process');
                missing.forEach(perm => {
                    const tccService = perm === 'Accessibility' ? 'Accessibility' : 'ScreenCapture';
                    logger.info(`Attempting to reset TCC for ${tccService}...`);
                    spawn('tccutil', ['reset', tccService, 'com.electron.trackdesk']);
                });
                dialog.showMessageBox({
                    message: 'Permissions have been reset for the app. Please restart TrackDesk and grant permissions again when prompted.',
                    buttons: ['OK']
                });
                return false;
            }
        }

        return true;
    }
}

module.exports = new MacOSPermissionGuard();
