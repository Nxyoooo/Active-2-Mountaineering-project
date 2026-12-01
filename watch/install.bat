@echo off
rem Matterwatch auf die Uhr installieren - ohne Tizen-Studio-IDE.
rem Voraussetzungen: Uhr per "sdb connect <IP>:26101" verbunden,
rem Zertifikatsprofil "matterwatch" im Certificate Manager angelegt.
rem Aufruf: install.bat            (Tizen Studio in C:\tizen-studio)
rem         install.bat D:\tizen   (anderer Installationsordner)
setlocal
set "TIZEN=C:\tizen-studio"
if not "%~1"=="" set "TIZEN=%~1"
set "TOOLS=%TIZEN%\tools"
set "CLI=%TOOLS%\ide\bin\tizen.bat"
set "SDB=%TOOLS%\sdb.exe"
set "PROFILE=matterwatch"
set "OUT=%TEMP%\matterwatch-build"

if not exist "%CLI%" (echo Tizen-CLI nicht gefunden: %CLI% & goto fail)

echo [1/4] Dateien sammeln ...
if exist "%OUT%" rmdir /s /q "%OUT%"
mkdir "%OUT%"
robocopy "%~dp0." "%OUT%" /E /XF README.md install.bat .project .tproject *.wgt /XD .buildResult .sign >nul
if errorlevel 8 (echo Kopieren fehlgeschlagen & goto fail)

echo [2/4] Verpacken und signieren mit Profil "%PROFILE%" ...
call "%CLI%" package -t wgt -s %PROFILE% -- "%OUT%"
set "WGT="
for %%f in ("%OUT%\*.wgt") do set "WGT=%%f"
if not defined WGT (echo Keine .wgt erzeugt - Profilname oder Passwort pruefen. & goto fail)

echo [3/4] Auf die Uhr installieren ...
"%SDB%" install "%WGT%" > "%OUT%\install.log" 2>&1
type "%OUT%\install.log"
findstr /l /c:"val[fail]" /c:"error:" "%OUT%\install.log" >nul && (echo. & echo Installation fehlgeschlagen - siehe Meldung oben. & goto fail)

echo [4/4] App starten ...
"%SDB%" shell app_launcher -s MttrWtch01.Matterwatch
echo Fertig.
pause
exit /b 0

:fail
pause
exit /b 1
