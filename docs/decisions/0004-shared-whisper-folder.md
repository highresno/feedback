# 0004: Whisper is shared by all apps in %LOCALAPPDATA%\Whisper

Date: 2026-12-10
Status: Accepted

## Context
Magnus will build more apps that use Whisper. Each app keeping its own copy wastes hundreds of MB per model and downloads again.

## Decision
`whisper-cli.exe` lives in `%LOCALAPPDATA%\Whisper\bin\cpu` (always) and `bin\cuda` (NVIDIA build, only when an NVIDIA driver 528+ is found; tried first, `bin\cuda\.failed` disables it after one failure), models (`ggml-<name>.bin`) in `%LOCALAPPDATA%\Whisper\models`. An app checks there first and downloads only what is missing. A `.downloading` lock file in the folder stops two apps downloading at once (older than 30 min = stale). Feedback moves its old `%LOCALAPPDATA%\Feedback\whisper` there on start.

## Why
Magnus chose one shared folder over searching the whole PC: predictable, fast, and only whisper.cpp files are usable anyway.

One OpenAI key for all apps: Windows Credential Manager, service `Whisper`, user `openai-api-key`. Defaults: model `small`, language Norwegian.
