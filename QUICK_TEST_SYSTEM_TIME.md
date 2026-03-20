# ⚡ QUICK TEST - System Time Change Method

**Time Required**: 10 minutes  
**Difficulty**: Easy  
**What You'll Test**: Full pending update workflow

---

## 🎬 Test Scenario

You'll:
1. Change system time to 11:50 PM
2. Start monitoring
3. Wait until 12:00 AM (or jump to it)
4. Verify pending flag is saved
5. Restart app
6. Verify modal appears and auto-starts after submit

---

## 📝 Step-by-Step Instructions

### STEP 1: Start App (1 min)

Open PowerShell and run:
```powershell
cd D:\dektop_tarcking\desktop_tracking
npm start
```

Wait for app to load and login.

**Status**: ✓ App running, logged in

---

### STEP 2: Change System Time to 11:50 PM (2 min)

**Windows 11/10**:
1. Right-click system tray clock → **Adjust date/time**
2. Toggle **"Set time automatically"** → OFF
3. Click **"Change"** → Set time to **11:50 PM**
4. Click **"Change"** to confirm
5. Wait 10 seconds for system to update

**Verify it worked**:
```powershell
Get-Date
```
Should show ~11:50 PM

**Status**: ✓ System time set to 11:50 PM

---

### STEP 3: Start Monitoring (1 min)

In the app:
1. Click **"START MONITORING"** button
2. Wait 5 seconds for it to activate
3. Verify status shows **"Monitoring Active"**

**Status**: ✓ Monitoring started at 11:50 PM

---

### STEP 4: Jump to 12:00 AM (Midnight) (1 min)

**Windows Settings**:
1. Right-click system tray clock → **Adjust date/time**
2. Click **"Change"** → Set time to **12:00 AM** (or 00:00)
3. Click **"Change"** to confirm
4. Wait 10 seconds

**Verify it worked**:
```powershell
Get-Date
```
Should show 12:00 AM

**Expected in App**:
- Monitoring stops automatically
- Status changes to "Idle"
- Check logs for: `"Marking session as pending project update"`

**Status**: ✓ Midnight triggered, monitoring stopped

---

### STEP 5: Verify Pending Flag Saved (1 min)

Open PowerShell and check:

```powershell
cd D:\dektop_tarcking\desktop_tracking
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired, pendingSessionData
```

**Expected Output**:
```
projectUpdateRequired : True
pendingSessionData    : @{_id=session_XXXXX; projects=System.Object[]; timestamp=XXXXX}
```

**PASS**: ✓ Shows `projectUpdateRequired = True`  
**FAIL**: ✗ Shows `False` or null

If FAIL → Check logs:
```powershell
Get-Content logs.txt -Tail 30 | Select-String "pending|Marking"
```

**Status**: ✓ Pending flag saved correctly

---

### STEP 6: Close & Restart App (2 min)

**Close app**:
```powershell
taskkill /IM electron.exe /F
```

Wait 2 seconds, then **restart**:
```powershell
npm start
```

Wait for app to fully load (30 seconds).

**Expected**:
- App auto-logs in
- Monitoring is NOT auto-started
- Status shows "Idle"

**Status**: ✓ App restarted with pending flag

---

### STEP 7: Verify Pending Flag Still There (1 min)

Check session file again:

```powershell
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired, pendingSessionData
```

**Expected**:
- `projectUpdateRequired = True` (same as before)
- `pendingSessionData._id` is the SAME

**PASS**: ✓ Pending survived restart  
**FAIL**: ✗ Flag is now False or _id changed

**Status**: ✓ Pending state persisted

---

### STEP 8: Click "START MONITORING" & Check Modal (1 min)

In the app:
1. Click **"START MONITORING"** button
2. Wait 1 second

**Expected Modal**:
- Title: **"Previous Session Updates Required"**
- Cancel button: **HIDDEN** (cannot close)
- Shows project cards with:
  - Project name
  - "Update:" text field
  - "Hours Worked:" number field
  - Submit button

**PASS**: ✓ Modal appears with pending updates  
**FAIL**: ✗ No modal, monitoring starts directly

**Status**: ✓ Modal appeared (mandatory)

---

### STEP 9: Fill & Submit Updates (2 min)

In the modal:
1. Click on first project card
2. Fill **"Update:"** field:
   ```
   Completed testing for pending update workflow
   ```
3. Fill **"Hours Worked:"** field:
   ```
   4.5
   ```
4. Click **"SUBMIT & PROCEED"** button

**Expected**:
- Modal closes (1-2 seconds)
- Success message appears
- Monitoring status changes to "Monitoring Active"
- "START" button becomes disabled
- "STOP" button becomes enabled

**PASS**: ✓ Updates submitted, monitoring auto-started  
**FAIL**: ✗ Modal stays open or error appears

Check logs:
```powershell
Get-Content logs.txt -Tail 20 | Select-String "submitted|success"
```

**Status**: ✓ Updates submitted, monitoring resumed

---

### STEP 10: Cleanup - Restore System Time (1 min)

**Windows Settings**:
1. Right-click system tray clock → **Adjust date/time**
2. Toggle **"Set time automatically"** → ON
3. Wait 10 seconds for system to sync

**Verify**:
```powershell
Get-Date
```
Should show current date/time

**Status**: ✓ System time restored

---

## ✅ Test Results

### Did Everything Pass?

- [ ] Step 5: Pending flag saved (`projectUpdateRequired = True`)
- [ ] Step 7: Pending flag survived restart (same value)
- [ ] Step 8: Modal appeared and was mandatory
- [ ] Step 9: Submit worked, monitoring auto-started

**If ALL checked**: ✅ **TEST PASSED! Feature works!**

**If ANY failed**: ⚠️ **See troubleshooting below**

---

## 🔴 If Something Failed

### Issue: Pending flag not saved (Step 5)

**What to do**:
1. Check logs:
```powershell
Get-Content logs.txt -Tail 50 | Select-String "Midnight|pending|auto-stop"
```

2. Verify you waited for 12:00 AM display
3. Check app showed "Idle" status
4. Try again with clear restart between attempts

**Fix**: Ensure app detects time change, may need to wait a few seconds

---

### Issue: Pending flag lost after restart (Step 7)

**What to do**:
1. This indicates a persistence bug
2. Check session file before and after:
```powershell
# Before restart:
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired

# After restart:
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired
```

3. If it changed from `True` to `False`, code needs fix

**Report**: This is a critical bug, notify developer

---

### Issue: Modal doesn't appear (Step 8)

**What to do**:
1. Check if pending flag exists:
```powershell
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired
```

2. If it's `False`, then Step 5 or 7 failed first
3. If it's `True` but modal doesn't appear, check logs:
```powershell
Get-Content logs.txt -Tail 30 | Select-String "Check pending|pending updates"
```

4. Check browser console (F12) for errors

**Report**: If pending flag is `True` but modal missing, this is a UI bug

---

### Issue: Auto-start doesn't work (Step 9)

**What to do**:
1. Check if submit was successful:
```powershell
Get-Content logs.txt -Tail 20 | Select-String "submitted|Project updates"
```

2. Check if error in console (F12)
3. Check network tab for failed API calls

**Report**: If submit successful but auto-start fails, this is a code bug

---

## 📊 Quick Reference

### Key Verification Commands

**Check pending flag**:
```powershell
Get-Content session_v2.json | ConvertFrom-Json | Select-Object projectUpdateRequired
```

**Check current system time**:
```powershell
Get-Date
```

**View recent logs**:
```powershell
Get-Content logs.txt -Tail 50
```

**Search logs for pending messages**:
```powershell
Get-Content logs.txt | Select-String "pending|Marking session|submitted"
```

**Kill app**:
```powershell
taskkill /IM electron.exe /F
```

**Restart app**:
```powershell
npm start
```

---

## 🎯 Summary

This test validates:
- ✅ Midnight detection works
- ✅ Pending state saved to disk
- ✅ Pending state survives restart
- ✅ Modal appears and blocks continuation
- ✅ Submit works and auto-starts monitoring

**Total Time**: ~10 minutes  
**Effort**: Easy  
**Value**: Complete workflow validation

---

**Ready to test? Start with STEP 1! 🚀**
