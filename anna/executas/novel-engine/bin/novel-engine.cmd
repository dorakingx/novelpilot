@echo off
rem Platform Node shim (Windows). The archive ships no Node; Anna provides it via ANNA_NODE_EXECUTABLE.
if "%ANNA_NODE_EXECUTABLE%"=="" (
  echo novel-engine: platform Node runtime not available on this Agent 1>&2
  exit /b 78
)
"%ANNA_NODE_EXECUTABLE%" "%~dp0..\dist\main.js" %*
