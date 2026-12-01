@echo off
setlocal EnableExtensions
title Doodle Text - Photoshop Plugin Installer

set "HERE=%~dp0"
set "SRC=%HERE%payload"
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.momo.doodletext"

echo.
echo  ==================================================
echo     Doodle Text  -  Photoshop Plugin  v1.0.0
echo  ==================================================
echo.
echo   Requirements : Photoshop 2021 or newer (Windows)
echo   No admin rights, no Creative Cloud needed.
echo.

if not exist "%SRC%\CSXS\manifest.xml" goto :nofile

echo   Install to :
echo     %DEST%
echo.

if exist "%DEST%" (
    echo   Existing version found, replacing...
    rmdir /s /q "%DEST%" >nul 2>&1
)

if not exist "%APPDATA%\Adobe\CEP\extensions" mkdir "%APPDATA%\Adobe\CEP\extensions" >nul 2>&1

xcopy "%SRC%" "%DEST%\" /E /I /Y /Q >nul
if errorlevel 1 goto :copyfail
if not exist "%DEST%\CSXS\manifest.xml" goto :copyfail
if not exist "%DEST%\index.html" goto :copyfail

echo   Plugin files copied OK.

echo.
echo   Enabling Photoshop developer extension mode...
for %%V in (9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28) do (
    reg add "HKCU\SOFTWARE\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
)
echo   Done.

echo.
echo  ==================================================
echo     INSTALL SUCCESSFUL
echo  ==================================================
echo.
echo   Next steps :
echo     1. Restart Photoshop (if it is running)
echo     2. Menu: Window  -^>  Extensions (Legacy)  -^>  Doodle Text
echo        On a Chinese UI: ChuangKou -^> KuoZhan(JiuBan) -^> WenZi TuYa Kuai
echo     3. Lasso a rough loop on your image, then click the Generate button
echo.
echo   Fonts are NOT bundled (they are commercial fonts).
echo   Install your own handwriting font for the best look.
echo   Without one it falls back to the system KaiTi font.
echo.
echo   To uninstall, just delete this folder :
echo     %DEST%
echo.
goto :done

:nofile
echo.
echo   [ERROR] Plugin files not found.
echo   Please EXTRACT the whole zip FIRST, then run this file.
echo   Do not run it from inside the zip viewer.
echo.
goto :done

:copyfail
echo.
echo   [ERROR] Failed to copy the plugin files.
echo   Try right-clicking this file and choosing "Run as administrator".
echo.
goto :done

:done
echo   Press any key to close...
pause >nul
endlocal
