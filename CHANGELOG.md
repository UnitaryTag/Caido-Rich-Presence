# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1]

### Changed

- README: added a Disclosures section (Discord as the only external service, exactly what is sent, logs, the Windows helper process, the built-in Discord application) and a note that this is a community plugin, not affiliated with Caido.
- Reconnect attempts back off up to 5 minutes while Discord is not running.
- Settings are validated in the backend, and project names, Replay tab names and custom text are kept out of the log.

## [0.1.0]

### Added

- Discord Rich Presence for Caido: shows the current Caido page live (for example "Browsing HTTP history"), starting from the page already open, with a live timer for the current page and the total time in Caido.
- Optional project name and Replay tab name, both off by default for programs under NDA, plus custom details text.
- Settings page in the sidebar under Plugins, and under Settings → Plugins → Discord Rich Presence.
- Windows support through a small PowerShell bridge, since the Caido runtime cannot open named pipes. The plugin talks to it over a token-protected TCP connection on 127.0.0.1.
