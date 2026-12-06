# Auto-Thread Discord bot

A small Discord bot that opens a thread under every new message posted in the channels you choose.

It is also the reference example for [discord-mel](https://www.npmjs.com/package/discord-mel), a framework over
discord.js: the bot logic is tiny, so the repository reads as a tour of how a discord-mel project is structured.


## Quick start

You need a Discord account and a test server where you can add bots. Then either Docker or Node 26 with pnpm.

1. **Create the bot.** In the [Discord developer portal](https://discord.com/developers/applications),
   create an application, then in **Bot**:
   - Copy the token (**Reset Token**).
   - Optionally enable **Message Content Intent**. Without it, threads are named `{author} — {date}`
     instead of using the message text.

2. **Invite it** to your test server, replacing `APP_ID` with the application ID from **General Information**:

   ```
   https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=309237711872
   ```

   The permissions are View Channel, Read Message History, Create Public Threads and Send Messages in Threads.

3. **Start the bot** with the token:

   ```sh
   echo 'DISCORD_TOKEN=your-token' > .env
   docker compose -f compose.yaml up -d --build
   ```

   Or without Docker:

   ```sh
   pnpm install
   pnpm run build
   DISCORD_TOKEN=your-token pnpm start
   ```

4. **Watch a channel**: in your server, run `/autothread add channel:#some-channel`, then post a message there.
   A thread opens under it.


## Tour of the code

Read the files in this order. Each step introduces one discord-mel concept.

### 1. Bootstrap: [`src/index.ts`](src/index.ts)

`new Bot({ appPath, configFile, intents, optionalIntents })` creates the discord-mel bot: it loads the config,
the state and its own built-in event handlers, and creates the discord.js client.
The bootstrap then registers the command (`bot.commands.add()`) and the listeners (`bot.loadEventSubscriber()`),
and logs in with `bot.start()`.

- **Intents**: `Guilds` and `GuildMessages` are required. `MessageContent` is privileged, so it is passed in
  `optionalIntents`: discord-mel requests it only if it is enabled for the application, instead of failing the login.
- **Config file**: `config.json` if it exists, else [`config.default.json`](config.default.json).
  The `MEL_CONFIG` environment variable overrides the path.

### 2. Configuration: [`config.default.json`](config.default.json)

```json
{
  "token": "${DISCORD_TOKEN}",
  "stateFile": "data/state.json",
  "logLevel": "INFO",
  "global": { "messageCommands": false },
  "defaults": {
    "nameTemplate": "{author} — {content}",
    "autoArchiveDuration": 1440,
    "greeting": null
  },
  "bootstrapChannels": {}
}
```

- discord-mel reads its own keys: `token`, `stateFile`, `logLevel` and `global`.
  `${VAR}` placeholders are replaced with environment variables, so secrets stay out of the file.
  `global.messageCommands` turns off discord-mel's prefix commands (`!command`), which this bot does not use.
- Every other key is the application's, available on `bot.config` (typed in [`src/types.ts`](src/types.ts)):
  - `defaults`: options of newly watched channels (see [Channel options](#channel-options)).
  - `bootstrapChannels`: guild ID → list of channel IDs, for example `{ "123": ["456", "789"] }`.
    They are watched on first start, so the bot works without running any command.

To customize it, copy `config.default.json` to `config.json` (ignored by git), or mount your own file in Docker
(see [`compose.yaml`](compose.yaml)).

### 3. Listeners: [`src/listeners/messageCreate.ts`](src/listeners/messageCreate.ts)

A listener extends discord-mel's `AbstractEventSubscriber`: `getSubscribedEvents()` maps discord.js events to its
methods, and the bot calls them through its hooks. Errors they throw are logged by discord-mel.

On `messageCreate`, the listener:

1. Ignores messages outside guilds, from bots or webhooks, and system messages.
2. Ignores channels that are not watched, and messages that already have a thread.
3. Ignores members with one of the channel's ignored roles.
4. Checks the bot's permissions in the channel, and logs the guild and channel IDs if one is missing.
5. Creates the thread with discord.js's `message.startThread()`. **This is where discord-mel ends**: it has no
   thread abstraction, so the code uses discord.js directly from there, as commented in the file.
6. Posts the greeting in the thread, if the channel has one.

[`src/listeners/cleanup.ts`](src/listeners/cleanup.ts) forgets a guild when the bot is removed from it
(`guildDelete`), and a channel when it is deleted (`channelDelete`).

### 4. Command: [`src/commands/autothread.ts`](src/commands/autothread.ts)

A command extends discord-mel's `AbstractCommand`:

- `applicationCommands` holds the slash command definitions (discord.js builders). discord-mel registers them in
  every guild when the bot is ready, and in guilds it joins later.
- `guildOnly` and `permissions` are checked by discord-mel before running the command; the
  `/autothread` command also requires Manage Channels on Discord's side (`setDefaultMemberPermissions`).
- `onCommandInteraction()` receives the interaction and routes it to the subcommand.

### 5. State: [`src/services/watchlist.ts`](src/services/watchlist.ts)

discord-mel keeps a JSON state for the bot: `bot.state.db` reads it, and `bot.state.setState()` changes it and
saves it to `stateFile`. A backup of the previous state is kept next to it at each start.
The watchlist service stores each guild's watched channels there, so changes made with `/autothread` survive restarts:

```json
{
  "guilds": {
    "<guildId>": {
      "channels": {
        "<channelId>": { "nameTemplate": "{author} — {content}", "autoArchiveDuration": 1440, "greeting": null, "ignoreRoles": [] }
      }
    }
  }
}
```

The rules live in [`src/services/`](src/services/) and are tested without Discord:
[`threadName.ts`](src/services/threadName.ts) renders thread names (a pure function),
[`watchlist.ts`](src/services/watchlist.ts) manages the state, and
[`permissions.ts`](src/services/permissions.ts) lists the permissions the bot is missing.


## Reference

### Slash commands

All commands require the Manage Channels permission, and their replies are only visible to you.

| Command | Effect |
| --- | --- |
| `/autothread add <channel> [template] [archive] [greeting]` | Watch a channel, or update its options. Use `-` as template or greeting to reset it. |
| `/autothread remove <channel>` | Stop watching a channel |
| `/autothread list` | Show watched channels and their options, flagging missing permissions |
| `/autothread preview <channel> <text>` | Show the thread name a message with this text would get |

Only text and announcement channels can be watched: forum channels and threads are rejected.

### Channel options

| Option | Values | Default |
| --- | --- | --- |
| `nameTemplate` | Text with `{author}`, `{content}`, `{date}` and `{channel}` | `{author} — {content}` |
| `autoArchiveDuration` | 60, 1440, 4320 or 10080 minutes | 1440 |
| `greeting` | Message posted in each new thread, or `null` | `null` |
| `ignoreRoles` | Role IDs whose members' messages get no thread | `[]` |

`{content}` is the first line of the message, without markdown and mentions. When it is empty (for example, a
message with only an attachment, or without the Message Content intent), the name is `{author} — {date}`.
Names are cut to Discord's limit of 100 characters.

`ignoreRoles` has no command option: set it in `defaults` in the config, or in the state file while the bot is stopped.

### Environment variables

| Variable | Description |
| --- | --- |
| `DISCORD_TOKEN` | Bot token, required |
| `MEL_CONFIG` | Path of the config file, optional |


## Development

```sh
pnpm install
pnpm run lint
pnpm run typecheck
pnpm test
```

With Docker, `docker compose watch` builds a development image and restarts the bot when `src/` changes
([`compose.override.yaml`](compose.override.yaml)). The state is kept in the `state` volume.

discord-mel is currently installed from [`vendor/`](vendor/README.md), a build that includes the framework fixes
listed in [FRAMEWORK_GAPS.md](FRAMEWORK_GAPS.md).

### Manual checklist

Run it against a test guild before a release:

- [ ] `/autothread add` on a text channel, then post a message: a thread named `Author — message` opens within 2 seconds.
- [ ] Post a message with only an attachment: the thread is named `Author — YYYY-MM-DD`.
- [ ] A message from another bot or a webhook gets no thread.
- [ ] Open a thread on a message by hand before the bot: no error is logged.
- [ ] `/autothread add` with a greeting: the greeting is posted in new threads.
- [ ] `/autothread add` on a forum channel is rejected.
- [ ] `/autothread preview` shows the expected name.
- [ ] Remove Create Public Threads from the bot in a watched channel: messages are skipped, a warning with the
      guild and channel IDs is logged, and `/autothread list` flags the channel.
- [ ] Restart the bot: `/autothread list` shows the same channels.
- [ ] Disable the Message Content intent in the portal and restart: the bot starts, logs a warning, and names
      threads `Author — YYYY-MM-DD`.
- [ ] Delete a watched channel: it disappears from `/autothread list`.
- [ ] `/autothread remove`, then post a message: no thread.
