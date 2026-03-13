const express = require('express');
const bodyParser = require('body-parser');
const logger = require('../logger');

class BrowserActivityServer {
    constructor() {
        this.app = express();
        this.port = 3210; // Updated port for stability and to match user request
        this.lastActivity = null;
        this.server = null;

        this.app.use(bodyParser.json());

        // Verbose Logging for debugging connectivity
        this.app.use((req, res, next) => {
            logger.info(`Incoming request: ${req.method} ${req.url}`);
            res.header('Access-Control-Allow-Origin', '*');
            res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');

            if (req.method === 'OPTIONS') {
                return res.sendStatus(200);
            }
            next();
        });

        this.app.get('/', (req, res) => {
            res.send('Browser Activity Server is Running on Port 3210');
        });

        this.app.post('/browser-activity', (req, res) => {
            const { url, title, domain, timestamp } = req.body;
            logger.info(`Received activity payload: ${url} (${domain || 'no-domain'})`);

            if (!url) {
                logger.warn('DEBUG: Received browser activity with no URL');
                return res.status(400).json({ status: 'error', message: 'No URL provided' });
            }

            this.lastActivity = {
                url,
                title,
                domain: domain || (url ? new URL(url).hostname : 'unknown'),
                timestamp: timestamp || Date.now()
            };

            logger.info(`Browser activity received: ${title || 'No Title'} (${url}) | Domain: ${this.lastActivity.domain}`);
            res.status(200).json({ status: 'success' });
        });
    }

    start() {
        if (this.server) return;

        this.server = this.app.listen(this.port, () => {
            logger.info(`Browser activity server listening on port ${this.port}`);
        });
    }

    stop() {
        if (this.server) {
            this.server.close();
            this.server = null;
            logger.info('Browser activity server stopped');
        }
    }

    getLastActivity() {
        return this.lastActivity;
    }

    clearActivity() {
        this.lastActivity = null;
    }
}

module.exports = new BrowserActivityServer();
