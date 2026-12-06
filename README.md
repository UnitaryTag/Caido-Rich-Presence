# Caido Rich Presence

A [Caido](https://caido.io) plugin that shows what you are doing in Caido on your Discord profile.

- **Details line:** the Caido page you are on, such as "Replaying requests" or "Browsing HTTP history". You can replace it with your own text.
- **Elapsed time** since Caido started.
- **Project name** (optional and **off by default**). Project names often name the target, and anyone who can see your Discord profile can read them.

Request contents, hosts and URLs are never sent to Discord.

## Setup

1. Create an application at <https://discord.com/developers/applications>. Discord shows its name after "Playing", so "Caido" works well.
2. Optional: under **Rich Presence → Art Assets**, upload an image with the key `caido`.
3. Copy the application's **Application ID**.
4. Install the plugin in Caido, then open **Settings → Plugins → Discord Rich Presence** and paste the ID.
5. Keep the Discord desktop app running. The browser version of Discord does not support Rich Presence.

## How it connects

The Discord desktop app listens on a local IPC endpoint:

- **macOS and Linux:** a Unix socket (`discord-ipc-N` in the temp or runtime directory, including Flatpak and Snap). The plugin backend connects to it directly.
- **Windows:** a named pipe (`\.\pipe\discord-ipc-N`). The plugin tries the pipe directly first. If Caido's backend runtime cannot open named pipes, it starts a small hidden PowerShell process. That process opens the pipe and relays bytes over stdin and stdout. It uses only built-in Windows components.

## Development

```sh
pnpm install
pnpm build     # creates dist/plugin_package.zip
pnpm watch     # live reload with the Caido Devtools plugin
pnpm typecheck
pnpm lint
```

The project uses Node 24 and pnpm 10 (see `mise.toml`).

Install `dist/plugin_package.zip` in Caido through **Plugins → Install package**.

## Releasing

1. Bump `version` in `caido.config.ts` and add a matching entry to `CHANGELOG.md`.
2. Run the **Release** workflow from the Actions tab on `main`. It builds the package and signs it with the `PRIVATE_KEY` secret (an Ed25519 key).

## License

MIT
