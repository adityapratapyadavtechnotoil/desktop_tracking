# 🧪 PENDING PROJECT UPDATE WORKFLOW - TEST GUIDE

**Test Date**: March 18, 2026  
**Version**: 1.0  
**Tester**: antigravity  
**Status**: Ready for Testing

---

## 📋 Test Overview

This document provides step-by-step instructions to test the **Pending Project Update Workflow** - a feature that ensures project updates are captured even when monitoring force-stops at midnight.

### What You're Testing
- ✅ Midnight auto-stop marks session as pending
- ✅ Pending state persists across app restart
- ✅ User forced to submit update before monitoring starts
- ✅ Auto-start after successful submission

---

## 🚀 Quick Start (5 Minutes)

### Prerequisites
- App is running: `npm start`
- You're logged in
- System time can be changed (for testing)

### Fast Test Path

```
1. START MONITORING
   └─ Click "START MONITORING" button

2. TRIGGER MIDNIGHT
   └─ Change system time to 12:00 AM
      OR modify code to force trigger

3. VERIFY PENDING SAVED
   └─ Check session_v2.json has projectUpdateRequired=true

4. RESTART APP
   └─ taskkill /IM electron.exe /F
   └─ npm start

5. CHECK MODAL
   └─ Click "START MONITORING"
   └─ ✅ Should show mandatory update modal

6. SUBMIT & VERIFY
   └─ Fill in projects
   └─ Click "SUBMIT"
   └─ ✅ Should auto-start monitoring
```

---

## 📝 Detailed Test Cases

### Test Case 1: Midnight Auto-Stop Detection
**Objective**: Verify midnight auto-stop triggers correctly

**Steps**:
1. Start app and login
2. Click "START MONITORING"
3. Wait for monitoring to become active (screenshots begin)
4. Change system time to 11:55 PM
5. Wait until 12:00 AM (or change directly to 12:00 AM)
6. Observe app behavior

**Expected Results**:
- ✅ Monitoring stops automatically
- ✅ Status changes to "Idle"
- ✅ Logs show: `"Midnight auto-stop condition met"`
- ✅ Logs show: `"Marking session as pending project update"`

**Pass/Fail**: __________

---

### Test Case 2: Pending Flag Saved to Disk
**Objective**: Verify pending state is persisted in session file

**Steps** (After Test Case 1 - Midnight Auto-Stop):
1. Open PowerShell terminal
2. Navigate to: `D:\dektop_tarcking\desktop_tracking`
3. Run command:
```powershell
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired, pendingSessionData | Format-List
```

**Expected Results**:
- ✅ `projectUpdateRequired: True`
- ✅ `pendingSessionData` contains:
  - `_id`: session ID (format: `session_TIMESTAMP`)
  - `projects`: empty array
  - `timestamp`: numeric value

**Sample Output**:
```
projectUpdateRequired : True
pendingSessionData    : @{_id=session_1710756000000; projects=System.Object[]; timestamp=1710756000000}
```

**Pass/Fail**: __________

---

### Test Case 3: Pending State Survives App Restart
**Objective**: Verify pending flag is not lost when app restarts

**Steps** (After Test Case 2 - Pending Flag Saved):
1. Close the app:
```powershell
taskkill /IM electron.exe /F
```

2. Wait 2 seconds

3. Restart the app:
```
npm start
```

4. Wait for app to fully load and auto-login

5. Check session file again:
```powershell
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired, pendingSessionData
```

**Expected Results**:
- ✅ App auto-logs in
- ✅ Monitoring is NOT auto-started (status shows "Idle")
- ✅ `projectUpdateRequired` is still `True`
- ✅ `pendingSessionData` still has same `_id`
- ✅ "START" button is enabled
- ✅ "STOP" button is disabled

**Pass/Fail**: __________

---

### Test Case 4: Mandatory Update Modal Appears
**Objective**: Verify update modal appears and cannot be skipped

**Steps** (After Test Case 3 - App Restarted):
1. App is running with pending flag set
2. Click "START MONITORING" button
3. Observe modal behavior

**Expected Results**:
- ✅ Modal appears immediately (within 1 second)
- ✅ Title reads: "Previous Session Updates Required"
- ✅ Cancel button is HIDDEN (cannot skip)
- ✅ Project cards are displayed
- ✅ Each project shows:
  - Project name
  - "Update:" text field
  - "Hours Worked:" number field
  - Submit button

**Pass/Fail**: __________

---

### Test Case 5: Submit Project Updates
**Objective**: Verify user can submit updates and monitoring starts

**Steps** (After Test Case 4 - Modal Appeared):
1. Fill in first project:
   - Update field: "Completed API authentication"
   - Hours Worked: "4.5"

2. Fill in second project (if present):
   - Update field: "Fixed responsive design"
   - Hours Worked: "2.0"

3. Click "SUBMIT & PROCEED" button

4. Observe:
   - Modal closes
   - Success message appears
   - Monitoring begins

**Expected Results**:
- ✅ Modal closes after ~2 seconds
- ✅ Success alert: "Previous updates submitted. Starting monitoring now..."
- ✅ Monitoring status changes to "Monitoring Active"
- ✅ Timers start counting
- ✅ "START" button becomes disabled
- ✅ "STOP" button becomes enabled
- ✅ Logs show: `"Project updates submitted successfully"`

**Pass/Fail**: __________

---

### Test Case 6: Manual Stop Doesn't Trigger Pending
**Objective**: Verify normal stop doesn't mark as pending

**Steps**:
1. Monitoring is active (from Test Case 5)
2. Click "STOP MONITORING" button
3. Verify behavior
4. Restart app

**Expected Results**:
- ✅ Monitoring stops
- ✅ Session is cleared (not pending)
- ✅ App restarts normally without pending flag
- ✅ Next "START" shows normal behavior (no mandatory modal)

**Pass/Fail**: __________

---

### Test Case 7: Network Error Handling
**Objective**: Verify graceful handling of network errors

**Steps**:
1. Start monitoring
2. Trigger midnight auto-stop
3. App restarts with pending flag
4. Disconnect internet (or simulate API failure)
5. Click "START MONITORING"

**Expected Results** (One of):
- ✅ If API unreachable: Error message shown, modal stays open, user can retry
- ✅ If network recovers: User can submit updates
- ✅ Pending state is preserved for retry

**Pass/Fail**: __________

---

### Test Case 8: System Sleep Scenario
**Objective**: Verify pending state survives system sleep

**Steps**:
1. Start monitoring at 11:50 PM
2. Let system sleep (close laptop or use sleep command)
3. Resume system at 1:00 AM next day
4. Verify app behavior
5. Check for pending flag

**Expected Results**:
- ✅ On resume: checkMidnightAutoStop() detects cross-day boundary
- ✅ Session marked as pending
- ✅ App restarts → pending state persists
- ✅ Next "START" shows mandatory modal

**Pass/Fail**: __________

---

## 🔍 Log File Verification

### Key Log Messages to Look For

After each test, check logs for these messages:

```
✅ "Midnight auto-stop condition met"
   └─ Appears when midnight detected

✅ "Marking session as pending project update after midnight auto-stop"
   └─ Appears when pending flag is set

✅ "Session saved with pending flag. Session ID: session_..."
   └─ Confirms session persisted

✅ "Session has pending project update. Keeping monitoring IDLE"
   └─ Appears when app detects pending on startup

✅ "Check pending updates"
   └─ Appears when checking for pending updates

✅ "Project updates submitted successfully"
   └─ Appears after user submits updates
```

### How to View Logs

**Option 1: PowerShell**
```powershell
Get-Content logs.txt -Tail 100 | Select-String "pending|Midnight|submitted"
```

**Option 2: Search in File**
```powershell
Select-String "Marking session as pending" logs.txt
```

**Option 3: View Recent Logs**
```powershell
Get-Content logs.txt -Tail 50
```

---

## 📊 Test Summary Table

| Test # | Test Name | Status | Notes |
|--------|-----------|--------|-------|
| 1 | Midnight Auto-Stop | _____ | |
| 2 | Pending Flag Saved | _____ | |
| 3 | Pending Survives Restart | _____ | |
| 4 | Mandatory Modal Appears | _____ | |
| 5 | Submit Updates | _____ | |
| 6 | Manual Stop | _____ | |
| 7 | Network Error | _____ | |
| 8 | System Sleep | _____ | |

---

## 🐛 If Something Goes Wrong

### Issue: Modal doesn't appear

**Troubleshooting**:
1. Check `projectUpdateRequired` in session file
2. Check logs for "Check pending updates failed"
3. Verify API is accessible: 
   ```
   GET https://office-time-tracking-zfzf.vercel.app/api/monitor/pending-updates?userId=YOUR_ID
   ```
4. Check browser console for errors (DevTools: F12)

### Issue: Pending flag not saved

**Troubleshooting**:
1. Verify `internalStopMonitoring()` was called with `isMidnightStop=true`
2. Check logs: "Marking session as pending"
3. Verify `session_v2.json` is writable
4. Check `lastSavedDate` matches current date

### Issue: Session clears on restart

**Troubleshooting**:
1. Check if `projectUpdateRequired=true` in session file
2. Verify `getRawSession()` logic in sessionManager.js
3. Check logs: "Session has pending project update"
4. Verify no errors in `sessionManager.loadSession()`

### Issue: Auto-start doesn't work after submission

**Troubleshooting**:
1. Check backend API response after submission
2. Verify `submitPendingUpdatesOnly()` calls `await this.start()`
3. Check logs: "Project updates submitted successfully"
4. Verify no errors in recursive `start()` call

---

## 🔧 Code Modifications for Testing

### To Force Midnight Check (without changing system time)

**File**: `main.js` → `checkMidnightAutoStop()` function

**Change**:
```javascript
// Original:
const isMidnight = now.getHours() === 0;

// Temporary (for testing):
const isMidnight = true;  // Always trigger
```

**IMPORTANT**: Revert before production!

### To Enable DevTools Console

**File**: `main.js` → `createWindow()` function

**Uncomment**:
```javascript
// mainWindow.webContents.openDevTools();
// becomes:
mainWindow.webContents.openDevTools();
```

Then you can check console for JavaScript errors.

---

## ✅ Sign-Off Checklist

After completing all tests:

- [ ] Test Case 1 passed: Midnight auto-stop detected
- [ ] Test Case 2 passed: Pending flag saved to file
- [ ] Test Case 3 passed: Pending survives restart
- [ ] Test Case 4 passed: Modal appears and is mandatory
- [ ] Test Case 5 passed: Updates submit and auto-start works
- [ ] Test Case 6 passed: Manual stop doesn't break workflow
- [ ] Test Case 7 passed: Network errors handled gracefully
- [ ] Test Case 8 passed: System sleep scenario works
- [ ] All log messages found in logs.txt
- [ ] No unexpected errors in console

**Overall Status**: ✅ PASS / ⚠️ ISSUES

**Issues Found**:
```
1. _________________________________
2. _________________________________
3. _________________________________
```

**Tester Name**: ____________________

**Test Date**: ____________________

**Comments**:
```




```

---

## 📞 Support

If you encounter issues:

1. **Check logs first**: 
   ```powershell
   Get-Content logs.txt -Tail 100
   ```

2. **Check session file**:
   ```powershell
   Get-Content session_v2.json | ConvertFrom-Json
   ```

3. **Open DevTools**:
   - Press: `F12` in app
   - Check Console for errors
   - Check Network tab for API calls

4. **Report findings**:
   - Include: Test case number
   - Include: Log excerpts
   - Include: Error messages
   - Include: Steps to reproduce

---

## 🎯 Testing Goals

This test verifies:
- ✅ Pending state is correctly marked at midnight
- ✅ Pending state persists across app restarts
- ✅ User cannot bypass update requirement
- ✅ System handles errors gracefully
- ✅ Workflow auto-completes after submission
- ✅ Backup: Manual stop still works normally

**When all tests pass**: Feature is production-ready! 🚀

---

**Good luck with testing! Let me know if you hit any issues. 💪**
