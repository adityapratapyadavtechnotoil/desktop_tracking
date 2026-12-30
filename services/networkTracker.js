const { exec } = require('child_process');
const os = require('os');
const logger = require('../logger');

/**
 * Fetches network details including WiFi SSID, Local IP, and Public IP.
 */
async function getNetworkDetails() {
    const details = {
        wifi: 'N/A',
        localIp: 'N/A',
        publicIp: 'N/A'
    };

    try {
        // 1. Get Local IP
        details.localIp = getLocalIP();

        // 2. Get WiFi SSID (Windows specific)
        details.wifi = await getWiFiSSID();

        // 3. Get Public IP
        details.publicIp = await getPublicIP();

    } catch (err) {
        logger.error(`Error fetching network details: ${err.message}`);
    }

    return details;
}

/**
 * Gets the local IPv4 address.
 */
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            // Skip over non-IPv4 and internal (i.e. 127.0.0.1) addresses
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'N/A';
}

/**
 * Gets the WiFi SSID using netsh (Windows).
 */
function getWiFiSSID() {
    return new Promise((resolve) => {
        exec('netsh wlan show interfaces', { timeout: 5000 }, (error, stdout, stderr) => {
            if (error || stderr) {
                return resolve('N/A');
            }

            const lines = stdout.split('\n');
            for (const line of lines) {
                if (line.includes(' SSID') && !line.includes('BSSID')) {
                    const parts = line.split(':');
                    if (parts.length > 1) {
                        return resolve(parts[1].trim());
                    }
                }
            }
            resolve('N/A');
        });
    });
}

/**
 * Gets the public IP address using an external API.
 */
async function getPublicIP() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
        if (response.ok) {
            const data = await response.json();
            return data.ip;
        }
    } catch (err) {
        // Silent fail for public IP if offline or timed out
    } finally {
        clearTimeout(timer);
    }
    return 'N/A';
}

module.exports = { getNetworkDetails };
