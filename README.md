# Caido Rich Presence

A [Caido](https://caido.io) plugin that shows what you are doing in Caido on your Discord profile.

- **Details line:** the Caido page you are on, such as "Replaying requests" or "Browsing HTTP history". You can replace it with your own text.
- **Time on the current page:** Discord's live timer. It restarts whenever you switch pages.
- **Total time in Caido** on the second line, for example "2h 15m in Caido". It updates once a minute.
- **Project name** and **Replay tab name** (both optional and **off by default**). These can name the program you're testing, including ones under NDA, and anyone who can see your Discord profile can read them.

Request contents, hosts and URLs are never sent to Discord.

## Setup

1. Install the plugin in Caido.
2. Keep the Discord desktop app running. The browser version of Discord can't show Rich Presence.

That's it. Your Discord status shows **Playing Caido**, the current page, the time on that page, and your total time in Caido.

Options are on the **Discord Rich Presence** page in Caido's sidebar, under **Plugins**. The same page is also under **Settings → Plugins → Discord Rich Presence**:

- Turn the presence off.
- Hide the page, the time on the page, or the total time.
- In **Privacy**, show the project name or the open Replay tab's name. Both are off by default.
- Replace the page line with your own text.

### Using your own Discord application (optional)

The name after "Playing" comes from a Discord application, and the plugin has one built in. To show a different name:

1. Create an application at <https://discord.com/developers/applications>.
2. Optionally, upload an image under **Rich Presence → Art Assets**.
3. In the plugin settings, open **Advanced** and paste the application's ID. If you uploaded an image, enter its key there too.

## How it connects

The Discord desktop app listens on a local IPC endpoint:

- **macOS and Linux:** a Unix socket (`discord-ipc-N` in the temp or runtime directory, including Flatpak and Snap). The plugin backend connects to it directly.
- **Windows:** a named pipe (`\\.\pipe\discord-ipc-N`). Caido's backend runtime can't open named pipes, so the plugin starts a small hidden PowerShell process that uses only built-in Windows components:
  1. The process opens Discord's pipe.
  2. It listens once on a random `127.0.0.1` port.
  3. It accepts only a connection that starts with a random secret the plugin passed in when starting it.
  4. It relays bytes between that connection and Discord's pipe, and exits as soon as either side closes.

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
