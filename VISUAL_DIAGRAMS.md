# Visual Workflow Diagrams

## 1. Midnight Auto-Stop & Pending Update Marking

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    MONITORING ACTIVE - EVENING                           │
│  User working, monitoring running, screenshots every 5 minutes           │
└─────────────────────────────────────────────────────────────────────────┘

Time: 11:30 PM
  ↓
  [User might be sleeping or still working]
  ↓
  System continues monitoring
  ↓

Time: 11:55 PM
  ↓
  [Continue monitoring...]
  ↓

Time: 11:59:59 PM
  ↓
  checkMidnightAutoStop() runs (every minute)
  ↓
  now.getHours() = 23 (not yet midnight)
  ↓
  Return (condition not met)

───────────────────────────────────────────────────────────────────────────

Time: 00:00:00 AM (MIDNIGHT - NEW DAY)
  ↓
  checkMidnightAutoStop() runs (every minute)
  ↓
  now.getHours() = 0 ✓ (MIDNIGHT)
  ↓
  lastMidnightStopDate ≠ currentDate ✓
  ↓
  CONDITION MET!
  ↓
  internalStopMonitoring(null, false, TRUE)
  │
  └─ isMidnightStop = true
     ↓
     [Send final report]
     ↓
     [Stop all trackers]
     ↓
     SET: projectUpdateRequired = true
     SET: pendingSessionData = {
           _id: "session_" + Date.now(),
           projects: [],
           timestamp: Date.now()
         }
     ↓
     sessionManager.saveSession(state)
     ↓
     PERSIST TO DISK: session_v2.json
     {
       "projectUpdateRequired": true,
       "pendingSessionData": { ... },
       "userData": { ... },
       "monitoringState": "IDLE"
     }
     ↓
     SET: monitoringState = 'IDLE'

───────────────────────────────────────────────────────────────────────────

CRITICAL STATE SAVED
  ↓
  ✓ Session ID saved
  ✓ Pending flag set
  ✓ User data preserved
  ✓ All trackers stopped
  ↓
  Now SAFE to:
  - App crash
  - System sleep
  - System shutdown
  - Network disconnect

ALL DATA SURVIVES RECOVERY
```

---

## 2. System Sleep & Resume Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│              MONITORING ACTIVE - COMPUTER SLEEP SCENARIO                │
└─────────────────────────────────────────────────────────────────────────┘

Time: 11:50 PM
  ↓
  User closes laptop (Sleep)
  ↓
  powerMonitor.on('suspend')
  ↓
  scheduler.stopMonitoring()
  ↓
  Session saved
  ↓
  COMPUTER SLEEPING...

───────────────────────────────────────────────────────────────────────────

INSIDE SLEEP:
  - Midnight passes (12:00 AM)
  - checkMidnightAutoStop() NOT running (suspended)
  - Session NOT marked as pending yet
  ↓
  COMPUTER STILL SLEEPING...

───────────────────────────────────────────────────────────────────────────

Time: 1:00 AM (NEXT DAY)
  ↓
  User wakes up, opens laptop
  ↓
  powerMonitor.on('resume')
  ↓
  SYSTEM RESUMED
  ↓
  checkMidnightAutoStop() called explicitly
  ↓
  now.getHours() = 1
  ↓
  BUT: sessionDate = "Mon 11:50 PM" (from session start)
       currentDate = "Tue 1:00 AM"
       isDifferentDay = true ✓
  ↓
  lastMidnightStopDate ≠ currentDate
  ↓
  CONDITION MET!
  ↓
  internalStopMonitoring(null, false, TRUE)
  ↓
  [Same as above - mark pending]
  ↓
  Session saved with pending flag

───────────────────────────────────────────────────────────────────────────

KEY INSIGHT:
  The system detects BOTH:
  1. Precise midnight (00:00 hour)
  2. Cross-day boundary (different date)

  This catches:
  - Normal midnight stop
  - Sleep during monitoring + resume next day
  - App crash + restart next day
  - System shutdown + restart next day
```

---

## 3. Complete Next-Day Workflow

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    NEXT DAY MORNING - USER OPENS APP                     │
└─────────────────────────────────────────────────────────────────────────┘

TIME: 9:00 AM (Next Day)
  ↓
  User opens Desktop Tracking app
  ↓
  Electron app loads
  ↓

APP INITIALIZATION PHASE:
  ↓
  app.whenReady()
  ↓
  createWindow()
  ↓
  checkAutoLogin()
  ↓
  sessionManager.getRawSession()
  ↓
  Load: session_v2.json from disk
  ↓
  JSON Content:
  {
    "projectUpdateRequired": true,  ← KEY FLAG
    "pendingSessionData": {
      "_id": "session_1726...",
      "projects": [],
      "timestamp": 1726...
    },
    "userData": { ... },
    "monitoringState": "IDLE",
    "lastSavedDate": "2024-03-18"
  }
  ↓
  Detect: projectUpdateRequired = true
  ↓
  LOGIC: Don't auto-start monitoring!
  ↓
  If monitoringState was ACTIVE:
    - Set to IDLE (don't resume)
    - Load UI without auto-starting
  ↓
  Load: renderer/index.html
  ↓
  UI Displays:
    - Status: "Idle"
    - Start button: ENABLED
    - Stop button: DISABLED

───────────────────────────────────────────────────────────────────────────

USER SEES READY SCREEN (IDLE STATE)
  ↓
  [User reviews session, prepares updates]
  ↓
  User clicks: "START MONITORING"
  ↓

PENDING UPDATE CHECK PHASE:
  ↓
  MonitoringController.start() called
  ↓
  Check: this.state = IDLE ✓
  ↓
  Call: checkPendingUpdates()
  ↓
  [Async API Call begins]
  ↓
  GET /api/monitor/pending-updates?userId=USER_ID
  ↓
  Headers:
    Content-Type: application/json
  ↓
  BACKEND CHECKS:
  ├─ Is there a pending session for this user?
  ├─ YES: Return session details
  └─ NO: Return pendingUpdate=false
  ↓
  Backend Returns:
  {
    "pendingUpdate": true,
    "data": {
      "_id": "session_1726...",
      "projects": [
        {
          "projectId": "proj_123",
          "name": "Backend API Development",
          "_id": "6...",
          "hoursWorked": 0  // User hasn't filled this yet
        },
        {
          "projectId": "proj_456",
          "name": "Frontend UI Improvements",
          "_id": "5...",
          "hoursWorked": 0
        }
      ]
    }
  }
  ↓
  Frontend receives response
  ↓
  Store: this.pendingSessionId = "session_1726..."
  ↓
  Check: pending.projects.length > 0? ✓ YES
  ↓

MANDATORY MODAL PHASE:
  ↓
  window.StopMonitoringModal.show(projects, {
    title: "Previous Session Updates Required",
    isMandatory: true,        ← IMPORTANT: Blocks user
    onSubmit: submitPendingUpdatesOnly,
    onCancel: null            ← Cancel hidden!
  })
  ↓
  Modal Displays:
  ┌─────────────────────────────────────────────┐
  │ Previous Session Updates Required           │
  ├─────────────────────────────────────────────┤
  │                                             │
  │ [Project Card 1]                            │
  │  Backend API Development                    │
  │  ┌─────────────────────────────────────────┐│
  │  │ Update: [text field]                    ││
  │  │ Hours Worked: [number field]            ││
  │  └─────────────────────────────────────────┘│
  │                                             │
  │ [Project Card 2]                            │
  │  Frontend UI Improvements                   │
  │  ┌─────────────────────────────────────────┐│
  │  │ Update: [text field]                    ││
  │  │ Hours Worked: [number field]            ││
  │  └─────────────────────────────────────────┘│
  │                                             │
  ├─────────────────────────────────────────────┤
  │        [SUBMIT & PROCEED]                   │
  │  [Cancel Button: HIDDEN]                    │
  └─────────────────────────────────────────────┘
  ↓
  User cannot close without submitting!

───────────────────────────────────────────────────────────────────────────

USER FILLS & SUBMITS:
  ↓
  User enters:
  - Project 1: "Completed Auth APIs", 4.5 hours
  - Project 2: "Fixed responsive CSS", 2.0 hours
  ↓
  Clicks: "SUBMIT & PROCEED"
  ↓

PROJECT UPDATE SUBMISSION PHASE:
  ↓
  submitPendingUpdatesOnly(projectData) called
  ↓
  projectData = [
    {
      "projectId": "proj_123",
      "update": "Completed Auth APIs",
      "hoursWorked": 4.5
    },
    {
      "projectId": "proj_456",
      "update": "Fixed responsive CSS",
      "hoursWorked": 2.0
    }
  ]
  ↓
  getCurrentUser()
  ↓
  userId = user._id = "user_456"
  ↓
  Call: window.electronAPI.submitProjectUpdates({
    _id: "session_1726...",      ← Session ID from pending-updates API
    userId: "user_456",
    projects: projectData
  })
  ↓
  [Main Process IPC Handler]
  ↓
  POST https://office-time-tracking-zfzf.vercel.app/api/monitor/update-projects
  ↓
  Headers:
    Content-Type: application/json
  ↓
  Body:
  {
    "_id": "session_1726...",
    "userId": "user_456",
    "projects": [
      {
        "projectId": "proj_123",
        "update": "Completed Auth APIs",
        "hoursWorked": 4.5
      },
      {
        "projectId": "proj_456",
        "update": "Fixed responsive CSS",
        "hoursWorked": 2.0
      }
    ]
  }
  ↓
  BACKEND PROCESSING:
  ├─ Validate session ID exists
  ├─ Validate user ID matches
  ├─ Update session with projects
  ├─ Mark pending = false
  └─ Return success
  ↓
  Backend Response:
  {
    "success": true,
    "message": "Project updates recorded",
    "data": {
      "sessionId": "session_1726...",
      "updatedAt": "2024-03-18T09:35:00Z",
      "projectsUpdated": 2
    }
  }
  ↓
  Frontend receives: result.success = true
  ↓
  this.pendingSessionId = null
  ↓
  alert("Previous updates submitted. Starting monitoring now...")
  ↓
  await this.start()  [RECURSIVE CALL]
  ↓

RECURSIVE START (SECOND ATTEMPT):
  ↓
  MonitoringController.start()
  ↓
  Check: this.state = IDLE ✓
  ↓
  Call: checkPendingUpdates()
  ↓
  GET /api/monitor/pending-updates?userId=USER_ID
  ↓
  BACKEND CHECK:
  ├─ Is there a pending session for this user?
  ├─ NO: The pending was just cleared!
  └─ Return pendingUpdate=false, data=null
  ↓
  Frontend receives: pending = null
  ↓
  Check: pending && pending.projects? ✗ NO
  ↓
  Proceed with normal start!
  ↓
  await window.electronAPI.startMonitoring()
  ↓
  [Main Process]
  ↓
  sessionStartTime = Date.now()
  monitoringState = 'ACTIVE'
  scheduler.startMonitoring()
  monitoringWorker.start()
  ↓

MONITORING STARTED SUCCESSFULLY:
  ↓
  this.state = MonitoringState.ACTIVE
  ↓
  await this.syncSession()
  ↓
  this.notifyUI()
  ↓
  UI Updates:
    - Status: "Monitoring Active"
    - Start button: DISABLED
    - Stop button: ENABLED
    - Timers start: Session, Break, Meeting
  ↓
  Screenshots begin (every 5 minutes)
  ↓
  Activity tracking begins
  ↓

✅ WORKFLOW COMPLETE - MONITORING RUNNING NORMALLY
```

---

## 4. Manual Stop Workflow (No Pending)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                 USER MANUALLY STOPS - NORMAL WORKFLOW                    │
└─────────────────────────────────────────────────────────────────────────┘

MONITORING ACTIVE
  ↓
  User clicks: "STOP"
  ↓
  MonitoringController.stop()
  ↓
  Check: this.state = ACTIVE ✓
  ↓
  Call: checkPendingUpdates()
  ↓
  GET /api/monitor/pending-updates?userId=USER_ID
  ↓
  Backend: "No pending updates" (just stopped)
  ↓
  Response: pendingUpdate=false, data=null
  ↓
  Check: pending && pending.projects? ✗ NO
  ↓
  Perform: this.performStop()
  ↓
  → All trackers stopped
  → Session cleared
  → UI set to IDLE
  ↓
  internalStopMonitoring(null, false, false)
       [isMidnightStop=false, so NOT pending]
  ↓
  sessionManager.clearSession()
  ↓

✅ NORMAL STOP - SESSION CLEARED - READY FOR NEXT DAY
```

---

## 5. Error Scenarios

### Scenario A: Network Error During Pending Check

```
User clicks START
  ↓
checkPendingUpdates()
  ↓
GET /api/monitor/pending-updates
  ↓
Network Error! (No internet)
  ↓
catch (error)
  ↓
console.error("Check pending updates failed")
this.pendingSessionId = null
return null
  ↓
Check: pending? NO
  ↓
Allow monitoring to START
  ↓
⚠️  FALLBACK: Start even if can't verify pending
    (Better to run than to block)
    
Note: When internet returns, next session start
      will check for pending properly
```

### Scenario B: Network Error During Submission

```
User submits updates
  ↓
POST /api/monitor/update-projects
  ↓
Network Error!
  ↓
Response not ok
  ↓
throw new Error("API Error: Network failed")
  ↓
catch (error)
  ↓
alert("Error: Network error. Please try again.")
  ↓
this.pendingSessionId still set
this.start() NOT called
Modal stays OPEN
  ↓
User can RETRY when network recovered
  ↓
⚠️  BLOCKING: Forces user to retry (correct behavior)
    Ensures pending update is submitted
```

### Scenario C: Invalid Session ID

```
Backend receives:
{
  "_id": "invalid_session_id",
  "userId": "user_456",
  "projects": [...]
}
  ↓
Backend validation fails
  ↓
Response 400:
{
  "success": false,
  "error": "Session not found"
}
  ↓
Frontend checks: result.success? ✗ NO
  ↓
throw new Error("Session not found")
  ↓
alert("Error: Session not found. Please try again.")
  ↓
Modal stays OPEN
  ↓
⚠️  User might need to restart app or contact support
    But data is safe, ready for retry
```

---

## 6. State Persistence Through Events

```
┌─────────────────────────────────────────────────────────────────────────┐
│         HOW SESSION STATE SURVIVES VARIOUS EVENTS                        │
└─────────────────────────────────────────────────────────────────────────┘

EVENT: App Crash
  ↓
  Current: Session saved every 30 seconds
  ↓
  Recovery: App restart loads last saved state
  ↓
  Pending flag: ✓ Preserved if crash happened before midnight
             ✓ Will be marked pending on next start if past midnight

EVENT: System Sleep
  ↓
  powerMonitor.on('suspend')
  ↓
  All intervals/timers stopped
  ↓
  Session saved to disk
  ↓
  Recovery: powerMonitor.on('resume')
  ↓
  checkMidnightAutoStop() triggered
  ↓
  If past midnight: Mark as pending
  Else: Restore state normally

EVENT: System Shutdown
  ↓
  App cleanup handlers called
  ↓
  Final session save attempt
  ↓
  Recovery: App restart loads from disk
  ↓
  Same as sleep event

EVENT: Force Quit (SIGKILL)
  ↓
  No cleanup handlers run
  ↓
  Last saved session used (max 30s old)
  ↓
  Recovery: Possible 30-second loss of work
  ↓
  Pending flag: ✓ Preserved in last saved state

EVENT: Network Disconnect
  ↓
  API calls fail
  ↓
  But session continues locally
  ↓
  Screenshots queued to local file
  ↓
  Recovery: Network restored
  ↓
  Queue processes: Reports sent
  ↓
  Pending flag: No impact (local-only until submission)

EVENT: Backend Down
  ↓
  API calls fail
  ↓
  Pending check returns error
  ↓
  FALLBACK: Allow monitoring start
  ↓
  Recovery: Backend restored
  ↓
  Next start retries pending check
  ↓
  User forced to submit on next start

RESULT: Robust state machine - Data rarely lost
```

---

## 7. Complete State Diagram

```
                         ┌─────────────────────┐
                         │   APP START/LOGIN   │
                         └──────────┬──────────┘
                                    │
                    ┌───────────────┴───────────────┐
                    │  Load session_v2.json         │
                    └───────────────┬───────────────┘
                                    │
                         ┌──────────┴──────────┐
                         │                     │
              projectUpdateRequired=true?   NO │
                         │                     │
                        YES                    │
                         │                     │
          ┌──────────────┘                     │
          │                                    │
      ┌───▼─────────────────────┐         ┌───▼──────────────┐
      │  PENDING STATE (IDLE)   │         │  NORMAL (IDLE)   │
      │  - Modal blocked        │         │  - Start enabled │
      │  - Cannot start monitor │         │  - Stop disabled │
      └───┬─────────────────────┘         └───┬──────────────┘
          │                                    │
          │                              User clicks START
          │                                    │
          │                     ┌──────────────┘
          │                     │
          │            ┌────────▼────────┐
          │            │ checkPending    │
          │            │ (API call)      │
          │            └────────┬────────┘
          │                     │
          │         ┌───────────┴───────────┐
          │         │                       │
    STILL PENDING                    NO PENDING
          │                               │
          │                               │
    ┌─────▼──────────┐          ┌────────▼────────┐
    │  SHOW MODAL    │          │  START MONITOR  │
    │  (Mandatory)   │          │  (Normal)       │
    │  - User fills  │          └────────┬────────┘
    │  - Submits     │                   │
    └─────┬──────────┘          ┌────────▼────────┐
          │                     │   ACTIVE        │
          │                     │  Tracking:      │
          │                     │  - Screenshots  │
    ┌─────▼─────────────┐       │  - Activity     │
    │  SUBMIT UPDATES   │       │  - Apps used    │
    │  (POST API)       │       │  - Domain info  │
    └─────┬─────────────┘       └────────┬────────┘
          │                               │
    ┌─────▼──────────┐                    │
    │  Backend OK?   │                    │
    └──┬──────────┬──┘                    │
    YES│          │NO                     │
       │          │                       │
       │    ┌─────▼─────────────────┐    │
       │    │  Show Error           │    │
       │    │  Modal stays open     │    │
       │    │  User retries         │    │
       │    └───────────────────────┘    │
       │                                  │
    ┌──▼─────────────────────────────┐   │
    │ AUTO START MONITORING          │   │
    │ (Recursive start())            │   │
    │ ✓ checkPending returns null    │   │
    │ ✓ Enters ACTIVE state          │   │
    └──┬─────────────────────────────┘   │
       │                                  │
       ├──────────────────────────────────┤
       │                                  │
       │              ┌──────────────┐    │
       │              │   ACTIVE     │◄───┤
       │              │  Monitoring  │    │
       │              └──────┬───────┘    │
       │                     │            │
       │          User clicks STOP        │
       │                     │            │
       │              ┌──────▼───────┐    │
       │              │  STOPPING    │    │
       │              │  (Final      │    │
       │              │   report)    │    │
       │              └──────┬───────┘    │
       │                     │            │
       │              ┌──────▼────────┐   │
       │              │  IDLE         │   │
       │              │ (Session      │   │
       │              │  cleared)     │   │
       │              └───────────────┘   │
       │                                  │
       └──────────────────────────────────┘

Key Transitions:
→ PENDING (midnight auto-stop)
→ NORMAL (next day, no pending)
→ MODAL (pending updates required)
→ ACTIVE (after update submitted or if no pending)
→ IDLE (manual stop, session cleared)
```

---

## Summary

These diagrams show:

1. **Midnight Detection**: Precise hour check + cross-day detection
2. **Pending Marking**: Session persisted with flags
3. **System Resilience**: Sleep, restart, shutdown all handled
4. **Next-Day Workflow**: Complete user journey
5. **Error Handling**: Network failures, validation errors
6. **State Persistence**: Data survives various events
7. **State Machine**: Clear transitions between states

The workflow is **robust, user-friendly, and handles edge cases gracefully**.
