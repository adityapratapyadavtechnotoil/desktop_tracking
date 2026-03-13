# Electron Screenshot Uploader

A desktop application that automatically captures full-screen screenshots every 2 minutes and uploads them to Cloudinary.

## Features

- **Automated Scheduling**: Captures screenshots every 2 minutes using `node-cron`.
- **Cloudinary Integration**: Uploads directly to Cloudinary with dynamic folder pathing (`auto-screenshots/YYYY/MM/DD/`).
- **Reliability**: includes 3x retry logic for uploads and logs all actions to `logs.txt`.
- **System Tray Support**: Minimizes to tray on close with a functional context menu.
- **Minimalist UI**: Clean dark-themed interface with start/stop controls and status updates.

## Prerequisites

- [Node.js](https://nodejs.org/) (Latest LTS recommended)
- Cloudinary Account (Free tier works great)

## Installation

1. Clone or download this project.
2. Open a terminal in the project directory.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Configure environment variables:
   - Rename `.env.example` to `.env`.
   - Fill in your Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`).

## Usage

1. Start the application:
   ```bash
   npm start
   ```
2. Click **Start Monitoring** to begin the automated screenshot cycle.
3. The app will capture and upload a screenshot every 2 minutes.
4. Closing the window will minimize the app to the system tray. Use the tray icon to re-open the window or stop monitoring.

## Folder Structure

- `main.js`: Main Electron process and window management.
- `scheduler.js`: Manages the cron job for screenshot cycles.
- `screenshot.js`: Handles screen capture using `screenshot-desktop`.
- `cloudinary.js`: Handles uploads to Cloudinary via their SDK.
- `logger.js`: Simple file-based logging to `logs.txt`.
- `renderer/`: Contains HTML and JS for the UI.
- `preload.js`: Secure IPC bridge.
- `logs.txt`: Application logs (created on first run).
