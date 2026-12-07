# Auto-Thread Discord bot

A small Discord bot that opens a thread under every new message posted in the channels you choose.

It is also the reference example for [discord-mel](https://www.npmjs.com/package/discord-mel), a framework over
discord.js: the bot logic is tiny, so the repository reads as a tour of how a discord-mel project is structured.


## Quick start

You need a Discord account and a test server where you can add bots. Then either Docker or Node 26 with pnpm.

1. **Create the bot.** In the [Discord developer portal](https://discord.com/developers/applications),
   create an application, then in **Bot**:
   - Copy the token (**Reset Token**).
   - Optionally enable **Message Content Intent**. Without it, threads are named `{author} · {date}`
     instead of using the message text, and media-only channels get no threads.

2. **Invite it** to your test server. In **OAuth2 → OAuth2 URL Generator**, select:
   - Scopes: `bot` and `applications.commands`.
   - Bot permissions: View Channels, Read Message History, Create Public Threads and Send Messages in Threads.
   - Integration type: Guild Install.

   Open the generated URL and pick your server. Its permissions value should be `309237711872`.

3. **Start the bot**: put the token in a `.env` file, read by Docker Compose and by `pnpm start`:

   ```sh
   echo 'DISCORD_TOKEN=your-token' > .env
   ```

   Then start it with Docker:

   ```sh
   docker compose -f compose.yaml up -d --build
   ```

   Or without Docker:

   ```sh
   pnpm install
   pnpm run build
   pnpm start
   ```

4. **Watch a channel**: in your server, run `/autothread add` in the channel to watch, then post a message there.
   A thread opens under it.


## Deployment

The [Docker workflow](.github/workflows/docker.yml) publishes the production image to the GitHub Container
Registry as `ghcr.io/matiboux/discord-auto-thread-bot`, for amd64 and arm64 servers. The image is public: servers
pull it without logging in. The workflow runs after the checks pass:

- Each push to `main` publishes the `latest` and `sha-<commit>` tags.
- Each version tag (`v1.2.3`) publishes the `1.2.3` and `1.2` tags.
- Pull requests build the image without publishing it.

### Running it on a server

1. **Copy [`compose.yaml`](compose.yaml)** to a folder on the server, without `compose.override.yaml` (it is for
   development), and create a `.env` file next to it:

   ```sh
   DISCORD_TOKEN=your-bot-token
   # Optional
   LOG_LEVEL=INFO
   IMAGE_TAG=latest
   ```

2. **Start the bot:**

   ```sh
   docker compose pull
   docker compose up -d
   docker compose logs -f
   ```

   The container restarts on failure and after a reboot (`restart: unless-stopped`), as long as Docker starts
   with the server. Its logs are rotated at 3 files of 10 MB.

To update the bot, run `docker compose pull` and `docker compose up -d` again. To pin a version instead of
following `main`, set `IMAGE_TAG` to a version or `sha-<commit>` tag.

### Configuration and state in the container

- **Environment variables**: `DISCORD_TOKEN` and `LOG_LEVEL` cover the default configuration
  (see [Environment variables](#environment-variables)).
- **Config file**: to change other settings, copy [`config.default.json`](config.default.json) to `config.json`
  next to `compose.yaml`, and uncomment its volume in `compose.yaml`: the bot uses `/app/config.json` when it
  exists. Keep `"token": "${DISCORD_TOKEN}"` so the token stays in `.env`. A config file mounted elsewhere can be
  selected with `MEL_CONFIG`, set to its path inside the container.
- **State**: watched channels are saved in `/app/data` (the `state` volume), with the state of the last five starts
  as backups. To keep it in a folder of the server instead, replace `state:/app/data` with `./data:/app/data`, and
  make the folder writable by the container's user: `mkdir data && sudo chown 1000:1000 data`.
- **Stopping**: `docker compose stop` sends `SIGTERM`. The bot saves the state and disconnects before exiting.


## Tour of the code

Read the files in this order. Each step introduces one discord-mel concept.

### 1. Bootstrap: [`src/index.ts`](src/index.ts)

`new Bot({ appPath, configFile, intents, optionalIntents, handleProcessEvents })` creates the discord-mel bot:
it loads the config, the state and its own built-in event handlers, and creates the discord.js client.
The bootstrap then loads the watchlist service (`bot.loadService()`), registers the command (`bot.commands.add()`)
and the listeners (`bot.loadEventSubscriber()`), and logs in with `bot.start()`.

- **Intents**: `Guilds` and `GuildMessages` are required. `MessageContent` is privileged, so it is passed in
  `optionalIntents`: discord-mel requests it only if it is enabled for the application, instead of failing the login.
- **Config file**: `config.json` if it exists, else [`config.default.json`](config.default.json).
  The `MEL_CONFIG` environment variable overrides the path.
- **Process events**: with `handleProcessEvents`, discord-mel logs unhandled promise rejections, and on `SIGINT` or
  `SIGTERM` (`docker compose stop`, Ctrl+C) it disables the services, saves the state and disconnects before exiting.

### 2. Configuration: [`config.default.json`](config.default.json)

```json
{
  "token": "${DISCORD_TOKEN}",
  "stateFile": "data/state.json",
  "stateBackups": 5,
  "logLevel": "${LOG_LEVEL:-INFO}",
  "commandsScope": "global",
  "global": { "messageCommands": false },
  "defaults": {
    "nameTemplate": "{author} · {content}",
    "autoArchiveDuration": null,
    "greeting": null
  },
  "bootstrapChannels": {},
  "threadDelay": 2
}
```

- discord-mel reads its own keys: `token`, `stateFile`, `stateBackups`, `logLevel`, `commandsScope` and `global`.
  `${VAR}` placeholders are replaced with environment variables, so secrets stay out of the file.
  `commandsScope` and `stateBackups` are explained with the [command](#4-command-srccommandsautothreadts) and the
  [state](#5-state-srcserviceswatchlistts).
  `global.messageCommands` turns off discord-mel's prefix commands (`!command`), which this bot does not use.
- Every other key is the application's, available on `bot.config`. [`src/types.ts`](src/types.ts) declares these
  keys on discord-mel's `AbstractConfig` interface (TypeScript declaration merging), so `bot.config.defaults`
  is typed everywhere without casts:
  - `defaults`: options of newly watched channels (see [Channel options](#channel-options)).
  - `bootstrapChannels`: guild ID → list of channel IDs, for example `{ "123": ["456", "789"] }`.
    They are watched on first start, so the bot works without running any command.
  - `threadDelay`: seconds to wait after a message is posted before opening its thread, `0` to open it at once.
    The short wait keeps the thread from popping up as the message is sent. The bot then fetches the message
    again, so a message deleted in the meantime gets no thread, an edited one is named from its new text, and
    image links count for media-only channels once Discord has added their preview.

To customize it, copy `config.default.json` to `config.json` (ignored by git), or mount your own file in Docker
(see [`compose.yaml`](compose.yaml)).

### 3. Listeners: [`src/listeners/messageCreate.ts`](src/listeners/messageCreate.ts)

A listener extends discord-mel's `AbstractEventSubscriber`: `getSubscribedEvents()` maps discord.js events to its
methods, and the bot calls them through its hooks. Errors they throw are logged by discord-mel.

On `messageCreate`, the listener:

1. Ignores messages outside guilds, from bots or webhooks, and system messages.
2. Ignores channels that are not watched.
3. Waits `threadDelay` seconds, then fetches the message again: it stops if the message was deleted.
4. Ignores messages that already have a thread, from members with one of the channel's ignored roles, and without
   an image or a video in media-only channels.
5. Checks the bot's permissions in the channel, and logs the guild and channel IDs if one is missing.
6. Creates the thread with discord.js's `message.startThread()`. **This is where discord-mel ends**: it has no
   thread abstraction, so the code uses discord.js directly from there, as commented in the file.
7. Posts the greeting in the thread, if the channel has one.

[`src/listeners/cleanup.ts`](src/listeners/cleanup.ts) forgets a guild when the bot is removed from it
(`guildDelete`), and a channel when it is deleted (`channelDelete`).

### 4. Command: [`src/commands/autothread.ts`](src/commands/autothread.ts)

A command extends discord-mel's `AbstractCommand`:

- `applicationCommands` holds the slash command definitions (discord.js builders). With `"commandsScope": "global"`,
  discord-mel registers them once for the whole application when the bot is ready, so they are also available in
  guilds joined later. `setContexts(InteractionContextType.Guild)` hides `/autothread` in DMs.
  Without `commandsScope`, discord-mel registers them in each guild instead, which updates them instantly and
  suits development with a test guild.
- `guildOnly` and `permissions` are checked by discord-mel before running the command; the
  `/autothread` command also requires Manage Channels on Discord's side (`setDefaultMemberPermissions`).
- `addSubcommandHandler()` routes each subcommand to a method. Each method returns its reply text, sent as a
  message only visible to the user.
- `onAutocompleteInteraction()` answers Discord's suggestions while an autocomplete option is typed:
  `/autothread remove` suggests the watched channels, read from the state at each keystroke.

### 5. State: [`src/services/watchlist.ts`](src/services/watchlist.ts)

discord-mel keeps a JSON state for the bot: `bot.state.db` reads it, and `bot.state.setState()` changes it and
saves it to `stateFile`. At each start, a backup of the previous state is kept next to it (`state.json.bak`,
`state.json.bak.1`…): `stateBackups` keeps the last five.

The watchlist is a discord-mel service (`AbstractService`), loaded once in the bootstrap. The listeners and the
command get it with `bot.services.require(Watchlist)`, typed by its class. It stores each guild's watched channels
in the state, so changes made with `/autothread` survive restarts. Like the config, the shape of the state is
declared on discord-mel's `IBaseDB` interface in [`src/types.ts`](src/types.ts):

```json
{
  "guilds": {
    "<guildId>": {
      "channels": {
        "<channelId>": { "nameTemplate": "{author} · {content}", "autoArchiveDuration": null, "greeting": null, "ignoreRoles": [], "mediaOnly": false }
      }
    }
  }
}
```

The rules live in [`src/services/`](src/services/):
[`threadName.ts`](src/services/threadName.ts) renders thread names (a pure function),
[`watchlist.ts`](src/services/watchlist.ts) manages the state, and
[`permissions.ts`](src/services/permissions.ts) lists the permissions the bot is missing.

### 6. Tests: [`test/`](test/)

The tests run without Discord. [`test/helpers.ts`](test/helpers.ts) creates a real discord-mel bot without
config file (`configFile: null`) and without logging in, with the watchlist service loaded and its state in memory.
The listeners and the command are called directly with mocked discord.js messages and interactions.


## Reference

### Slash commands

All commands require the Manage Channels permission, and their replies are only visible to you.
Without a `channel` option, they apply to the channel where the command is run.

| Command | Effect |
| --- | --- |
| `/autothread add [channel] [template] [archive] [greeting] [media-only]` | Watch a channel, or update its options. Use `-` as template or greeting to reset it, and **Channel setting** as archive. |
| `/autothread remove [channel]` | Stop watching a channel. Only watched channels are suggested, including deleted ones. |
| `/autothread list` | Show watched channels and their options, flagging missing permissions |
| `/autothread preview <text> [channel]` | Show the thread name a message with this text would get |

Only text and announcement channels can be watched: forum channels and threads are rejected.

### Channel options

| Option | Values | Default |
| --- | --- | --- |
| `nameTemplate` | Text with `{author}`, `{content}`, `{date}` and `{channel}` | `{author} · {content}` |
| `autoArchiveDuration` | 60, 1440, 4320 or 10080 minutes, or `null` for the channel's **Hide After Inactivity** setting | `null` |
| `greeting` | Message posted in each new thread, or `null` | `null` |
| `ignoreRoles` | Role IDs whose members' messages get no thread | `[]` |
| `mediaOnly` | Only open threads under messages with an image, a video or a GIF, with or without text | `false` |

`{content}` is the first line of the message, without markdown and mentions. When it is empty (for example, a
message with only an attachment, or without the Message Content intent), the name is `{author} · {date}`.
Names are cut to Discord's limit of 100 characters.

`mediaOnly` needs the Message Content intent: without it, Discord does not send attachments to the bot either,
so media-only channels get no threads (`/autothread list` flags them).

`ignoreRoles` has no command option: set it in `defaults` in the config, or in the state file while the bot is stopped.

### Environment variables

| Variable | Description |
| --- | --- |
| `DISCORD_TOKEN` | Bot token, required |
| `LOG_LEVEL` | `DEBUG`, `INFO`, `WARN`, `ERROR` or `FATAL`, `INFO` by default |
| `MEL_CONFIG` | Path of the config file, optional |
| `IMAGE`, `IMAGE_TAG` | Image used by [`compose.yaml`](compose.yaml), `ghcr.io/matiboux/discord-auto-thread-bot:latest` by default |


## Development

```sh
pnpm install
pnpm run lint
pnpm run typecheck
pnpm test
```

With Docker, `docker compose watch` builds a development image and restarts the bot when `src/` changes
([`compose.override.yaml`](compose.override.yaml)). The state is kept in the `state` volume.

The bot requires discord-mel 1.11.0 or later.

Guild commands registered by an older version of the bot stay in Discord next to the global one, so
`/autothread` shows twice in those guilds. Remove them with the Discord API:
`PUT /applications/{id}/guilds/{guild}/commands` with an empty list.

### Manual checklist

Run it against a test guild before a release:

- [ ] `/autothread add` on a text channel, then post a message: a thread named `Author · message` opens about 2 seconds later.
- [ ] Post a message with only an attachment: the thread is named `Author · YYYY-MM-DD`.
- [ ] A message from another bot or a webhook gets no thread.
- [ ] Open a thread on a message by hand before the bot: no error is logged.
- [ ] `/autothread add` with a greeting: the greeting is posted in new threads.
- [ ] `/autothread add` with `media-only:True`: a photo without text gets a thread named `Author · YYYY-MM-DD`, a text-only message gets none.
- [ ] `/autothread add` on a forum channel is rejected.
- [ ] `/autothread preview` shows the expected name.
- [ ] Remove Create Public Threads from the bot in a watched channel: messages are skipped, a warning with the
      guild and channel IDs is logged, and `/autothread list` flags the channel.
- [ ] Restart the bot: `/autothread list` shows the same channels.
- [ ] Disable the Message Content intent in the portal and restart: the bot starts, logs a warning, and names
      threads `Author · YYYY-MM-DD`.
- [ ] Delete a watched channel: it disappears from `/autothread list`.
- [ ] `/autothread remove`: only watched channels are suggested. Remove one, then post a message there: no thread.
- [ ] Add the bot to another server: `/autothread` is available there without restarting, and not in DMs.
- [ ] Stop the bot (`docker compose stop` or Ctrl+C): it exits at once, and the state is kept.
