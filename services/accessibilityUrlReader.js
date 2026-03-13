const { exec } = require('child_process');
const logger = require('../logger');

/**
 * Reads the URL from the active browser window using UI Automation via PowerShell.
 * Supported browsers: Chrome, Edge, Brave, Firefox.
 */
async function getBrowserUrl(appName) {
    if (!appName) return null;

    const supportedBrowsers = [
        'Google Chrome', 'chrome', 'chrome.exe',
        'Microsoft Edge', 'msedge', 'msedge.exe',
        'Brave Browser', 'brave', 'brave.exe',
        'Mozilla Firefox', 'firefox', 'firefox.exe'
    ];

    if (!supportedBrowsers.includes(appName)) return null;

    return new Promise((resolve) => {
        // PowerShell script to find URL bar in common browsers
        // We look for AutomationElements with Name 'Address and search bar' or 'URL'
        const psScript = `
        Add-Type -AssemblyName UIAutomationClient
        $condition = New-Object -TypeName System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, "Address and search bar")
        if (!$condition) { $condition = New-Object -TypeName System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, "URL") }
        
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $activeWindow = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, 
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::IsEnabledProperty, $true)))
        
        if ($activeWindow) {
            $urlElement = $activeWindow.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            if ($urlElement) {
                $urlElement.Current.Value
            }
        }
        `.replace(/\n/g, ' ').trim();

        exec(`powershell -command "${psScript}"`, (error, stdout, stderr) => {
            if (error) {
                // logger.debug(\`Accessibility URL read error: \${error.message}\`);
                return resolve(null);
            }
            if (stderr) {
                // logger.debug(\`Accessibility URL read stderr: \${stderr}\`);
                return resolve(null);
            }
            const url = stdout.trim();
            resolve(url || null);
        });
    });
}

/**
 * Extracts domain from URL.
 */
function getDomainFromUrl(url) {
    if (!url) return null;
    try {
        if (!url.startsWith('http')) {
            url = 'http://' + url;
        }
        const parsed = new URL(url);
        return parsed.hostname;
    } catch (e) {
        return null;
    }
}

module.exports = {
    getBrowserUrl,
    getDomainFromUrl
};
