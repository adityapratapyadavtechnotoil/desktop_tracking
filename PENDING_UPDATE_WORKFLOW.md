# Pending Project Update Workflow

## Overview

This document describes the implementation of the **Pending Project Update Workflow**, which ensures that project updates are captured even when the system force-stops monitoring at midnight (12:00 AM) due to the user being unavailable (sleeping, powered down, etc.).

## Problem Statement

**Issue**: When monitoring is force-stopped at midnight:
- The user may be sleeping or the system may be powered down
- The user cannot immediately provide a project update
- Without a mechanism to track this, the update is lost

**Solution**: Implement a workflow that marks the session as requiring an update, forces the user to complete it before starting monitoring the next day, and handles system sleep/restart scenarios gracefully.

---

## Architecture Overview

### 1. Session Persistence Layer (`services/sessionManager.js`)

**New Fields**:
- `projectUpdateRequired` (boolean): Indicates if a project update is pending
- `pendingSessionData` (object): Contains session metadata needed for pending updates
  - `_id`: Session ID from backend
  - `projects`: List of projects for this session
  - `timestamp`: When the session was marked as pending

**Benefit**: Persists pending state across app restarts and system sleep/wake cycles.

### 2. Monitoring State Management (`main.js`)

**Midnight Auto-Stop Logic** (`checkMidnightAutoStop()`):
- Detects when 12:00 AM is reached OR a new day starts (handles sleep)
- Calls `internalStopMonitoring(null, false, true)` with `isMidnightStop=true` flag

**Enhanced Stop Function** (`internalStopMonitoring(projectData, skipFinalReport, isMidnightStop)`):
- **If `isMidnightStop=true`**: Marks session as pending project update
  ```javascript
  sessionState.projectUpdateRequired = true;
  sessionState.pendingSessionData = { _id: ..., projects: [] };
  sessionManager.saveSession(sessionState);
  ```
- **If manual stop**: Clears session normally

**API Handlers**:
- `ipcMain.handle('api:get-pending-updates', ...)`: Fetches pending updates from backend
- `ipcMain.handle('api:submit-project-updates', ...)`: Submits pending update and returns success

### 3. UI State Management (`renderer/services/MonitoringController.js`)

**Start Workflow** (`start()`):
1. Check for pending updates via `checkPendingUpdates()`
2. If pending updates exist:
   - Show mandatory `StopMonitoringModal` with title "Previous Session Updates Required"
   - Disable cancel button (mandatory)
   - Call `submitPendingUpdatesOnly()` on submit
3. If no pending updates: Allow monitoring to start normally

**Stop Workflow** (`stop()`):
1. Fetch projects for current session
2. Show `StopMonitoringModal` for user to input updates
3. Call `submitStopWithProjects()` on submit

**Pending Update Submission** (`submitPendingUpdatesOnly(projectData)`):
1. Extract session ID from `this.pendingSessionId`
2. Call API with: `{ _id: sessionId, userId, projects: projectData }`
3. On success: Clear pending state and automatically start monitoring
4. On error: Show error alert and allow retry

### 4. API Endpoints Called

#### GET `/api/monitor/pending-updates?userId=USER_ID`
**Response Format**:
```json
{
  "pendingUpdate": true,
  "data": {
    "_id": "session_id_123",
    "projects": [
      { "projectId": "proj_1", "name": "Project A" },
      { "projectId": "proj_2", "name": "Project B" }
    ]
  }
}
```

If no pending update:
```json
{
  "pendingUpdate": false,
  "data": null
}
```

#### POST `/api/monitor/update-projects`
**Request Format**:
```json
{
  "_id": "session_id_123",
  "userId": "user_id_456",
  "projects": [
    {
      "projectId": "proj_1",
      "update": "Completed API integration",
      "hoursWorked": 3.5
    }
  ]
}
```

---

## Workflow Diagrams

### Scenario 1: Manual Stop (Normal Case)
```
User Click "Stop"
  ↓
MonitoringController.stop()
  ↓
Fetch projects from API
  ↓
Show Project Update Modal (optional)
  ↓
submitStopWithProjects()
  ↓
POST /api/monitor/update-projects
  ↓
internalStopMonitoring() [manual, clears session]
  ↓
Session cleared, state = IDLE
```

### Scenario 2: Midnight Auto-Stop
```
12:00 AM (or new day detected)
  ↓
checkMidnightAutoStop()
  ↓
internalStopMonitoring(null, false, true) [isMidnightStop=true]
  ↓
Mark session as pending:
  - projectUpdateRequired = true
  - pendingSessionData = { _id, projects: [] }
  - SAVE session to disk
  ↓
App can now sleep/restart safely
```

### Scenario 3: Next Day Start (Pending Updates)
```
User opens app next morning
  ↓
Auto-login or manual login
  ↓
User clicks "Start Monitoring"
  ↓
MonitoringController.start()
  ↓
checkPendingUpdates()
  ↓
GET /api/monitor/pending-updates?userId=USER_ID
  ↓
Backend returns: { pendingUpdate: true, data: { _id, projects: [...] } }
  ↓
Show Mandatory Modal: "Previous Session Updates Required"
  ↓
User fills in project updates
  ↓
submitPendingUpdatesOnly(projectData)
  ↓
POST /api/monitor/update-projects with _id
  ↓
API confirms success
  ↓
Call start() again [recursively]
  ↓
checkPendingUpdates() [now returns null]
  ↓
Start monitoring normally
```

### Scenario 4: System Sleep & Restart
```
Monitoring ACTIVE
  ↓
System goes to sleep (power event)
  ↓
scheduler.stopMonitoring() called
  ↓
Session saved with pending flag [if near midnight]
  ↓
User restarts computer next morning
  ↓
App launches, auto-login restores session
  ↓
sessionManager.loadSession() detects projectUpdateRequired=true
  ↓
Monitoring NOT auto-started (monitoringState stays IDLE)
  ↓
User clicks "Start Monitoring"
  ↓
Pending update workflow (see Scenario 3)
```

---

## Code Flow

### Session Restoration Logic

**On App Launch** (`checkAutoLogin()` in main.js):
```javascript
const saved = await sessionManager.getRawSession();

if (saved && saved.userData) {
    currentUser = saved.userData;
    // ... restore all session variables
    
    // CRITICAL: Check for pending updates
    if (saved.projectUpdateRequired && saved.pendingSessionData) {
        logger.info('Session has pending project update');
        monitoringState = 'IDLE'; // Don't auto-start
        // pendingSessionData is available for UI to use
    }
    
    // Only auto-start if monitoring was active AND no pending updates
    if (monitoringState === 'ACTIVE' && !saved.projectUpdateRequired) {
        scheduler.startMonitoring(...);
    }
}
```

### Pending Check Before Start

**In MonitoringController.start()**:
```javascript
async start() {
    if (this.state !== MonitoringState.IDLE) return;

    // Check backend for pending updates
    const pending = await this.checkPendingUpdates();
    
    if (pending && pending.projects && pending.projects.length > 0) {
        // Store session ID for later submission
        this.pendingSessionId = pending.sessionId;
        
        // Show mandatory modal
        window.StopMonitoringModal.show(pending.projects, {
            title: "Previous Session Updates Required",
            isMandatory: true,
            onSubmit: (projectData) => this.submitPendingUpdatesOnly(projectData),
            onCancel: () => console.log("Start blocked")
        });
        return; // Exit early, don't start monitoring
    }

    // No pending updates, proceed with normal start
    const success = await window.electronAPI.startMonitoring();
    if (success) {
        this.state = MonitoringState.ACTIVE;
        await this.syncSession();
        this.notifyUI();
    }
}
```

### Pending Update Submission

**In MonitoringController.submitPendingUpdatesOnly()**:
```javascript
async submitPendingUpdatesOnly(projectData) {
    const user = await window.electronAPI.getCurrentUser();
    const userId = user.id || user._id || user.userId;

    // Send to backend with session ID
    const result = await window.electronAPI.submitProjectUpdates({
        _id: this.pendingSessionId,      // Session ID from pending-updates API
        userId: userId,
        projects: projectData             // User-filled project updates
    });

    if (result.success) {
        this.pendingSessionId = null;     // Clear pending state
        
        // Automatically start monitoring after pending update is submitted
        await this.start();
    } else {
        alert(`Error: ${result.error}`);
    }
}
```

---

## Edge Cases Handled

### 1. **System Sleep During Active Monitoring**
- Power monitor detects sleep event
- `scheduler.stopMonitoring()` called
- If close to midnight or already past: Marks as pending
- On resume: checks pending state before auto-starting

### 2. **App Closed at Midnight**
- Session saved with `projectUpdateRequired=true`
- Next app launch: Restores session but doesn't auto-start
- User sees "Start" button enabled
- Clicking start triggers pending update workflow

### 3. **Computer Restarted Multiple Times**
- Session persisted to disk
- Each launch restores the pending state
- Prevents loss of pending update requirement

### 4. **Network Failure During Update Submission**
- API call fails
- Error shown to user
- Modal stays open, user can retry
- Session remains in pending state

### 5. **Backend Session ID Missing**
- Fallback to timestamp-based ID
- Logged for debugging

### 6. **Multiple Tabs/Windows** (if applicable)
- Single session file ensures consistency
- Only one instance can run at a time (single instance lock in place)

---

## User Experience Summary

| Scenario | User Action | System Response |
|----------|------------|-----------------|
| **Normal Stop** | Click "Stop" | Show optional project update modal → Submit → Clear session → IDLE |
| **Midnight Auto-Stop** | Sleep/Shutdown | System marks session pending → Saves to disk |
| **Next Day Start** | Click "Start" | Check pending → Show mandatory update modal → Block start |
| **Submit Pending** | Fill & click "Submit" | Submit to API → Auto-start monitoring |
| **Skip Update** | Try cancel on mandatory modal | Button disabled (mandatory) → Force retry |
| **Sleep & Restart** | System sleep + restart | Pending state persists → Restored on login |

---

## Testing Checklist

- [ ] Manual stop requests project update
- [ ] Pending update marked after midnight auto-stop
- [ ] App restart preserves pending state
- [ ] Start button shows mandatory update modal
- [ ] Cancel disabled on mandatory modal
- [ ] Submit pending update auto-starts monitoring
- [ ] System sleep doesn't lose pending state
- [ ] Network error allows retry
- [ ] Multiple stops accumulate projects correctly
- [ ] Next day detection works with sleep
- [ ] Session ID properly passed to API

---

## Files Modified

1. **`services/sessionManager.js`**
   - Added `projectUpdateRequired` and `pendingSessionData` fields

2. **`main.js`**
   - Updated `internalStopMonitoring()` to accept `isMidnightStop` flag
   - Updated `checkMidnightAutoStop()` to pass flag
   - Enhanced `ipcMain.handle('api:submit-project-updates', ...)` to return full response

3. **`renderer/services/MonitoringController.js`**
   - Enhanced `start()` to check pending updates before starting
   - Updated `submitPendingUpdatesOnly()` to auto-start after submission
   - Already has proper `checkPendingUpdates()` and API integration

4. **`preload.js`** (no changes needed - already exposes required APIs)

---

## API Contract

### Backend Expectations

1. **GET `/api/monitor/pending-updates?userId=USER_ID`**
   - Returns pending session with projects if exists
   - Used at app startup and before start

2. **POST `/api/monitor/update-projects`**
   - Accepts `_id` (session ID), `userId`, and projects array
   - Marks session as updated on backend
   - Returns success confirmation

---

## Logging

The system logs all key events:
- `"Midnight auto-stop condition met"`
- `"Marking session as pending project update after midnight auto-stop"`
- `"Check pending updates failed"` (if API error)
- `"Project updates submitted successfully"`

Helps with debugging and understanding user behavior.

---

## Future Enhancements

1. **Retry Logic**: Automatically retry failed submissions after network recovery
2. **Partial Updates**: Allow saving draft updates and resuming later
3. **Analytics**: Track how many updates are missed and later provided
4. **Grace Period**: Allow update submission within X hours after start
5. **Notifications**: Notify user about pending updates at app startup

---

## Summary

This implementation provides a **robust, reliable workflow** that:
✅ Captures project updates even after midnight auto-stop  
✅ Handles system sleep, restart, and network failures  
✅ Persists state across app restarts  
✅ Forces user compliance before allowing monitoring to resume  
✅ Maintains data integrity with proper error handling  

The solution is **clean, testable, and maintainable**.
