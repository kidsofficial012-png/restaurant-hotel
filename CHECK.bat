@echo off
cd /d %~dp0
echo Testing, please wait...
(call npm install && call npm test && call npm run build) > result.txt 2>&1
if errorlevel 1 (echo FAILED. Send the file result.txt) else (echo ALL PASSED)
pause
