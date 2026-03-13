const logger = require('../logger');

/**
 * Parses browser window titles to extract a likely site name or domain.
 * Example: "ChatGPT - Google Chrome" -> "ChatGPT"
 */
function parseTitle(title) {
    if (!title || typeof title !== 'string') return null;

    // Common suffixes for browsers
    const suffixes = [
        ' - Google Chrome',
        ' - Microsoft Edge',
        ' - Brave',
        ' - Mozilla Firefox',
        ' - Firefox'
    ];

    let extracted = title;

    for (const suffix of suffixes) {
        if (title.endsWith(suffix)) {
            extracted = title.substring(0, title.length - suffix.length);
            break;
        }
    }

    // Further split by " - " if it looks like "Site - Page"
    if (extracted.includes(' - ')) {
        const parts = extracted.split(' - ');
        // Usually the last part is more descriptive of the site or the first part
        // The user suggested title.split(" - ")[0]
        extracted = parts[0].trim();
    }

    return extracted.trim();
}

/**
 * Returns a fallback domain-like string from a title.
 */
function getTitleFallback(title) {
    const siteName = parseTitle(title);
    if (!siteName) return null;

    // Attempt to make it look like a domain if it doesn't have a space
    if (!siteName.includes(' ') && !siteName.includes('.')) {
        return `${siteName.toLowerCase()}.com`;
    }

    return siteName;
}

module.exports = {
    parseTitle,
    getTitleFallback
};
