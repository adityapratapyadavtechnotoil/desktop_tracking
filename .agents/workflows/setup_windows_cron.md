---
description: Setup Windows Task Scheduler for auto‑stop cron job
---
1. **Prerequisite** – Ensure Node.js is installed and available in the system PATH.
2. **Create the cron script** – The assistant has added `autoStopCron.js` and `runAutoStopCron.bat` to the project root.
3. **Register the scheduled task**
   // turbo
   ```powershell
   $action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c \"C:\\dektop_tarcking\\desktop_tracking\\runAutoStopCron.bat\""
   $trigger = New-ScheduledTaskTrigger -Daily -At 00:00
   $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
   Register-ScheduledTask -TaskName "AutoStopMonitoring" -Action $action -Trigger $trigger -Principal $principal -Description "Stops active monitoring sessions at midnight"
   ```
4. **Verify registration** – Run `schtasks /Query /TN "AutoStopMonitoring"` and confirm the task appears with the correct schedule.
5. **Test run** – Manually execute `runAutoStopCron.bat` to ensure the script runs without errors and updates the session file as expected.
```
