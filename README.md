# Caido Rich Presence

A [Caido](https://caido.io) plugin that shows what you are doing in Caido on your Discord profile.

- **Details line:** the Caido page you are on, such as "Replaying requests" or "Browsing HTTP history". You can replace it with your own text.
- **Time on the current page:** Discord's live timer. It restarts whenever you switch pages.
- **Total time in Caido** on the second line, for example "2h 15m in Caido". It updates once a minute.
- **Project name** and **Replay tab name** (both optional and **off by default**). These can name the program you're testing, including ones under NDA, and anyone who can see your Discord profile can read them.

Request contents, hosts and URLs are never sent to Discord.

> This is a community plugin. It is not made, affiliated with or endorsed by Caido Labs Inc. "Caido" and the Caido logo shown on Discord refer to the tool you are using.

## Disclosures

**External service: Discord.** The plugin's only purpose is to show your Caido activity as Discord Rich Presence, so it talks to the Discord desktop app running on your own computer, through Discord's local IPC connection. It needs the Discord desktop app, and therefore a Discord account. Discord then shows the status on your profile and handles it under Discord's Privacy Policy (discord.com/privacy).

**What is sent to Discord:**

| Data | When |
| --- | --- |
| A fixed page label, such as "Replaying requests" | By default (can be turned off) |
| Time on the current page, and total time in Caido | By default (each can be turned off) |
| Your own custom text | Only if you enter some |
| Project name | Only if you turn it on (off by default) |
| Name of the open Replay tab | Only if you turn it on (off by default) |

**What the plugin does not do:**
- It never sends requests, responses, hosts, URLs or findings anywhere.
- It has no telemetry, analytics or ads.
- It never contacts the developer or any server.
- It never loads anything from the internet, and never updates itself.
- Nothing is sent while the plugin is disabled.

**Logs.** Connection steps and a short summary of each status update are written to Caido's own local log. Project names, Replay tab names and custom text are left out of the log.

**Windows helper process.** On Windows, the plugin starts a hidden `powershell.exe` helper. See [How it connects](#how-it-connects) for why and how. The helper runs with `-EncodedCommand`, which is how PowerShell accepts a multi-line script; the encoding hides nothing. Its full source, including the small C# relay, is readable in [`packages/backend/src/discord/transports.ts`](packages/backend/src/discord/transports.ts). The helper:
- only accepts connections from `127.0.0.1`;
- only accepts a connection that starts with a one-time random secret;
- exits when Caido or Discord disconnects.

**Discord application.** The plugin includes the ID of the developer's Discord application, the one named "Caido". A Discord application ID is public and is not a secret. You can use your own application under **Advanced** in the settings.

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
