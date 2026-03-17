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
     * Since there is no direct "check" API that doesn't trigger a prompt, 
     * we usually rely on the first capture attempt or a specialized helper.
     */
    async checkScreenRecording() {
        if (!this.isMac) return true;

        // Electron doesn't have a direct boolean check for screen recording without triggering prompt.
        // A common trick is to check if we can get a window title or a small capture.
        // For now, we'll inform the user that it's required for screenshots.
        return true;
    }

    /**
     * Runs a full permission audit and prompts the user if anything is missing.
     */
    async auditPermissions() {
        if (!this.isMac) return true;

        const hasAccessibility = this.checkAccessibility(false);

        if (!hasAccessibility) {
            const { response } = await dialog.showMessageBox({
                type: 'warning',
                title: 'Permissions Required',
                message: 'TrackDesk requires Accessibility permissions to track active applications and idle time correctly.',
                detail: 'Please click "Open Settings" and enable TrackDesk in the Accessibility list.',
                buttons: ['Open Settings', 'Later'],
                defaultId: 0
            });

            if (response === 0) {
                this.openAccessibilitySettings();
                // Optionally quit or stay open
                return false;
            }
        }

        return true;
    }
}

module.exports = new MacOSPermissionGuard();
