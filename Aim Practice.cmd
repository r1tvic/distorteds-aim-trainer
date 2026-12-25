@echo off
rem Opens the trainer as its own full-screen window. Scores and settings live in the "profile" folder.
rem Forcing scale 1 keeps the crosshair at its true pixel size on any Windows display scale.
rem Turning off msImplicitSignin stops Edge signing this profile in with the PC's Microsoft account.
start "" msedge --app="file:///%~dp0index.html" --user-data-dir="%~dp0profile" --force-device-scale-factor=1 --start-fullscreen --disable-features=msImplicitSignin --no-first-run --no-default-browser-check
