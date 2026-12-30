# Contributing to herdr-files

1. [Report a bug or propose a feature](https://github.com/8link/herdr-files/issues/new/choose). Include your Herdr, herdr-core and herdr-files versions from **Updates**.
2. For a platform report, name the desktop OS, terminal OS and connection type. For WSL, specify whether you run the Windows app or the Linux app under WSLg. Remove secrets and private paths from logs and screenshots.
3. To test a checkout, open Herdr and run `sh install.sh` on Linux or macOS, or `.\install.ps1` in Windows PowerShell. Use [the installer matching your app](docs/installation.md#which-systems).
4. Try a local preview and an SSH upload and download with disposable files. Check names with spaces and compare the downloaded contents with the original. Report which steps passed.
5. For code changes, run `npm test` on Linux or macOS with Node.js 20+, `hc`, `sshd`, `ssh-keygen` and `scp`. The transfer suite starts a temporary SSH server on localhost. Include results and any skipped checks in your pull request.
