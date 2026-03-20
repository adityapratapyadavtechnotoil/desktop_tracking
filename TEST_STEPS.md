# 🧪 TEST STEPS - Simplified Pending Updates Workflow

**Date**: March 19, 2026  
**Time Required**: ~5 minutes  
**Status**: Ready to Test

---

## ⚡ QUICK TEST (5 Minutes)

### STEP 1: Kill App & Start Fresh
```powershell
cd D:\dektop_tarcking\desktop_tracking
taskkill /IM electron.exe /F
npm start
```
Wait for app to load and login automatically. ✓

---

### STEP 2: Set System Time to 11:50 PM
1. Right-click system clock → **Adjust date/time**
2. Toggle **"Set time automatically"** → **OFF**
3. Click **"Change"** → Set to **11:50 PM**
4. Click **"Change"** → Confirm

**Verify**:
```powershell
Get-Date
# Should show ~23:50:XX
```

✓ Time set to 11:50 PM

---

### STEP 3: Start Monitoring
In the app:
1. Click **"START MONITORING"** button
2. Wait 5 seconds for it to activate
3. Verify status shows **"Monitoring Active"**

✓ Monitoring started at 11:50 PM

---

### STEP 4: Jump to Midnight (12:00 AM)
1. Right-click system clock → **Adjust date/time**
2. Click **"Change"** → Set to **12:00 AM** (or 00:00)
3. Click **"Change"** → Confirm

**Verify**:
```powershell
Get-Date
# Should show 00:00:XX
```

**Watch the app**:
- Monitoring should STOP automatically
- Status should change to "Idle"
- Logs should show: `"Midnight auto-stop condition met"`

✓ Midnight auto-stop triggered

---

### STEP 5: Verify API Call Sent
Check logs:
```powershell
Get-Content logs.txt -Tail 20 | Select-String "Monitor API|stop|projectUpdateRequired"
```

**Expected Log**:
```
INFO: Monitor API success: Status stop
```

**Verify Backend Got It**: The backend should have received `projectUpdateRequired: true`

✓ API call sent to backend

---

### STEP 6: Restart App Next Day
1. Set system time to **9:00 AM** (simulate next day)
2. Kill and restart app:
```powershell
taskkill /IM electron.exe /F
npm start
```
3. Wait for auto-login (30 seconds)

✓ App restarted next day

---

### STEP 7: Click START MONITORING - Should Show Modal
1. Click **"START MONITORING"** button
2. Wait **1-2 seconds**

**Expected Modal**:
- ✅ Title: `"Previous Session Updates Required (2026-03-10)"`
- ✅ Cancel button: **HIDDEN** (cannot close)
- ✅ Shows project from API:
  - Project name: e.g., "Broot"
  - Input field: "Update:"
  - Input field: "Hours Worked:"
  - Button: "SUBMIT & PROCEED"

**Check Logs**:
```powershell
Get-Content logs.txt -Tail 20 | Select-String "pending|Checking|fetched"
```

**Expected Log**:
```
INFO: Checking pending updates...
INFO: Pending updates fetched
INFO: Showing mandatory project update modal
```

**PASS**: ✅ Modal appeared with projects from API  
**FAIL**: ⚠️ Modal didn't appear - check logs for "pending updates" errors

✓ Modal showed with date and projects from API

---

### STEP 8: Fill in Project Update
In the modal:
1. Click on the project card
2. Fill **"Update:"** field:
   ```
   Completed API integration and testing
   ```
3. Fill **"Hours Worked:"** field:
   ```
   4.5
   ```

✓ Project update filled

---

### STEP 9: Click SUBMIT & PROCEED
1. Click **"SUBMIT & PROCEED"** button
2. Watch what happens

**Expected Behavior**:
- ✅ Modal closes (1-2 seconds)
- ✅ Success alert: `"Previous updates submitted successfully. Starting monitoring now..."`
- ✅ Alert closes
- ✅ Monitoring starts automatically
- ✅ Status changes to **"Monitoring Active"**
- ✅ Timers start counting

**Check Logs**:
```powershell
Get-Content logs.txt -Tail 20 | Select-String "submitted|success|auto"
```

**Expected Log**:
```
INFO: Submitting pending updates...
INFO: Project updates submitted successfully
INFO: Monitoring started (Every 5 minutes)
```

**PASS**: ✅ Submit worked, monitoring auto-started  
**FAIL**: ⚠️ Error appeared - check logs

✓ Updates submitted, monitoring auto-started

---

### STEP 10: Restore System Time
```powershell
# Windows Settings:
# 1. Right-click clock → Adjust date/time
# 2. Toggle "Set time automatically" → ON
# 3. Wait 10 seconds
```

**Verify**:
```powershell
Get-Date
# Should show current real date/time
```

✓ System time restored

---

## ✅ TEST COMPLETE!

### Verification Checklist

| Step | Test | Result |
|------|------|--------|
| 1 | App starts fresh | ✓ / ✗ |
| 2 | Time set to 11:50 PM | ✓ / ✗ |
| 3 | Monitoring starts | ✓ / ✗ |
| 4 | Midnight auto-stop triggers | ✓ / ✗ |
| 5 | API call sent with projectUpdateRequired | ✓ / ✗ |
| 6 | App restarts next day | ✓ / ✗ |
| 7 | Modal appears with date and projects | ✓ / ✗ |
| 8 | Projects show from API (not hardcoded) | ✓ / ✗ |
| 9 | Can fill update and hours | ✓ / ✗ |
| 10 | Submit works and monitoring starts | ✓ / ✗ |

---

## 🔍 TROUBLESHOOTING

### Problem: Modal doesn't appear on step 7
**Cause**: Pending updates API not returning data  
**Fix**:
```powershell
# Check logs for API errors
Get-Content logs.txt | Select-String "pending-updates" -A 3

# Check if backend has pending records for your user
# Verify user ID matches in logs
```

---

### Problem: Modal shows but projects are empty
**Cause**: `assignProjects` array empty in API response  
**Fix**:
```powershell
# Check backend response structure
# Verify "assignProjects" is populated in API response
# Check backend logs for pending updates query
```

---

### Problem: Submit button doesn't work
**Cause**: `/api/monitor/update-projects` endpoint issue  
**Fix**:
```powershell
# Check logs for API errors
Get-Content logs.txt -Tail 30 | Select-String "submit|update-projects" -A 2
```

---

### Problem: Monitoring doesn't auto-start after submit
**Cause**: Response not parsed correctly  
**Fix**:
```powershell
# Check browser console (F12) for JS errors
# Check logs for "Monitoring started" message
```

---

## 📝 LOG VERIFICATION

Look for these messages in logs:

**At Midnight (Step 4)**:
```
INFO: Midnight auto-stop condition met
INFO: Stopping monitoring (Manual/Auto). Status: ACTIVE. IsMidnightStop: true
INFO: Monitor API success: Status stop
```

**On Restart (Step 6)**:
```
INFO: Auto-login successful
INFO: SessionManager: Restored session
```

**On START Click (Step 7)**:
```
INFO: Checking pending updates...
INFO: Pending updates fetched: 1 updates
INFO: Pending data: { date: "2026-03-10", assignProjects: [...] }
```

**On SUBMIT (Step 9)**:
```
INFO: Submitting pending updates...
INFO: Project updates submitted successfully
INFO: Monitoring started (Every 5 minutes)
```

---

## 🎯 SUCCESS CRITERIA

✅ **Test Passes If**:
1. Midnight auto-stop triggers at 12:00 AM
2. Modal appears next day with date displayed
3. Projects shown are from backend API (not hardcoded)
4. User can fill updates and hours
5. Submit works without errors
6. Monitoring auto-starts after submission
7. All expected log messages appear

---

## 💡 KEY DIFFERENCES FROM OLD WORKFLOW

| Old | New |
|-----|-----|
| Pending flag in local session file | Backend manages pending state |
| Hardcoded projects in modal | Projects fetched from API |
| Modal showed on login | Modal shows on START click |
| Manual projects list | Dynamic projects from `assignProjects` |
| Date wasn't shown | **Date shown in modal title** |

---

**Ready? Start with STEP 1! 🚀**
