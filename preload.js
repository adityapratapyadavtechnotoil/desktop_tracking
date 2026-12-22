const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    startMonitoring: () => ipcRenderer.invoke('start-monitoring'),
    startMeeting: () => ipcRenderer.invoke('start-meeting'),
    pauseMonitoring: (type) => ipcRenderer.invoke('pause-monitoring', type),
    stopMonitoring: (projectData) => ipcRenderer.invoke('stop-monitoring', projectData),
    getMonitoringState: () => ipcRenderer.invoke('get-monitoring-state'),
    getSessionStats: () => ipcRenderer.invoke('get-session-stats'),
    login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
    loginSuccess: (userData) => ipcRenderer.send('auth:login-success', userData),
    logout: () => ipcRenderer.send('auth:logout'),
    getDeviceId: () => ipcRenderer.invoke('auth:get-device-id'),
    saveRememberedCredentials: (creds) => ipcRenderer.invoke('auth:save-remembered-credentials', creds),
    getRememberedCredentials: () => ipcRenderer.invoke('auth:get-remembered-credentials'),
    openLogs: () => ipcRenderer.send('auth:open-logs'),
    getCurrentUser: () => ipcRenderer.invoke('auth:get-user'),
    onStatusUpdate: (callback) => ipcRenderer.on('status-update', (_event, value) => callback(value)),
    onMonitoringState: (callback) => ipcRenderer.on('monitoring-state', (_event, value, reason) => callback(value, reason)),
    onMonitoringStateAuto: (callback) => ipcRenderer.on('monitoring-state-auto', (_event, value) => callback(value)),
    openExternal: (url) => ipcRenderer.send('open-external', url),
    minimizeApp: () => ipcRenderer.send('minimize-app'),
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    onMidnightAutoStop: (callback) => ipcRenderer.on('midnight-auto-stop', (_event) => callback()),

    // Pending updates APIs
    checkPendingUpdates: () => ipcRenderer.invoke('api:check-pending-updates'),
    submitPendingUpdates: (payload) => ipcRenderer.invoke('api:submit-pending-updates', payload),
    getCloudinaryCredentials: () => ipcRenderer.invoke('api:get-cloudinary-credentials'),

    // Stop modal projects API
    getAllProjects: () => ipcRenderer.invoke('api:get-all-projects'),

    // macOS Permission APIs
    requestPermissions: () => ipcRenderer.invoke('api:request-permissions')
});
