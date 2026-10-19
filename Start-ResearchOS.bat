@echo off
setlocal
title ResearchOS

pushd "%~dp0"
if errorlevel 1 (
    echo Could not open the ResearchOS folder.
    pause
    exit /b 1
)

where node.exe >nul 2>nul
if errorlevel 1 goto missing_node
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing_node
where cargo.exe >nul 2>nul
if errorlevel 1 goto missing_rust

if not exist "node_modules\.bin\tauri.cmd" (
    echo Installing ResearchOS dependencies. Internet access is required.
    call npm.cmd install
    if errorlevel 1 goto failed
)

echo Starting ResearchOS. Keep this window open while using the app.
echo The first build may take a few minutes.
call npm.cmd run tauri dev
if errorlevel 1 goto failed
popd
exit /b 0

:missing_node
echo Node.js and npm were not found. Install Node.js and reopen this file.
goto failed

:missing_rust
echo Rust Cargo was not found. Install the Rust MSVC toolchain first.
goto failed

:failed
echo.
echo ResearchOS could not start. Review the error above.
echo See README.md for environment and proxy troubleshooting.
pause
popd
exit /b 1
