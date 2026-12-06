# discord-mel framework gaps

What this bot needed from discord-mel 1.8.1 and did not find. This list is input to the mel roadmap.

The fixes below were released in [discord-mel 1.9.0](https://github.com/matiboux/discord-mel/releases/tag/v1.9.0),
which the bot now depends on.

## Fixed in discord-mel 1.9.0

Each fix was merged as its own pull request.

| Gap | Impact on this bot | Pull request |
| --- | --- | --- |
| js-yaml 5 has no default export, so importing discord-mel crashes at startup | Bot cannot start at all | [#22](https://github.com/matiboux/discord-mel/pull/22) |
| `serialize` crashes on `null`; `unserialize` turns `null` and arrays into `{}` | `"greeting": null` and `ignoreRoles` are corrupted in config and state | [#23](https://github.com/matiboux/discord-mel/pull/23) |
| `setState` does not await `save`, so save errors are unhandled rejections | State changes can be lost silently | [#25](https://github.com/matiboux/discord-mel/pull/25) |
| The state file's directory is not created | Crash on first save with `stateFile: "data/state.json"` | [#26](https://github.com/matiboux/discord-mel/pull/26) |
| State backups are written with `JSON.stringify`, losing `Map` based data | Incomplete backups | [#27](https://github.com/matiboux/discord-mel/pull/27) |
| A throwing or rejecting hook callback is unhandled and stops the next callbacks | One failing listener breaks the others, or the process | [#24](https://github.com/matiboux/discord-mel/pull/24) |
| Replies use the deprecated `ephemeral` option | discord.js deprecation warnings | [#30](https://github.com/matiboux/discord-mel/pull/30) |
| A failing command replies "You are not allowed…", and the reply fails if it was already deferred | Wrong error message for users | [#31](https://github.com/matiboux/discord-mel/pull/31) |
| Slash commands are registered only in guilds known at startup; an unbound `logger.warn` crashes on fetch errors | `/autothread` is missing in guilds joined after startup | [#32](https://github.com/matiboux/discord-mel/pull/32) |
| `AbstractEventSubscriber` and its types are not exported | Listeners cannot be written as subscribers | [#33](https://github.com/matiboux/discord-mel/pull/33) |
| `applicationCommands` only accepts a plain `SlashCommandBuilder`, not one with subcommands | Type error on `/autothread`'s subcommands | [#34](https://github.com/matiboux/discord-mel/pull/34) |
| No environment variables in `config.json` | Token would have to be written in the file | [#35](https://github.com/matiboux/discord-mel/pull/35) |
| No `Bot` export (despite the README), intents are a second constructor argument, `absPath` is required | Spec's `new Bot({ appPath, configFile, intents })` is not possible | [#36](https://github.com/matiboux/discord-mel/pull/36) |
| No way to request a privileged intent only when it is enabled | Login fails without Message Content enabled | [#37](https://github.com/matiboux/discord-mel/pull/37) |
| Listens to the deprecated `ready` event, renamed `clientReady` (removed in discord.js v15) | Deprecation warning at startup | [#29](https://github.com/matiboux/discord-mel/pull/29) |
| `start()` without a token rejects with no error and no log | Silent failure when `DISCORD_TOKEN` is unset | [#28](https://github.com/matiboux/discord-mel/pull/28) |

## Still open (worked around in this project)

| Gap | Workaround | Where |
| --- | --- | --- |
| No thread abstraction | Threads are created and greeted with discord.js directly (expected, see the spec) | [messageCreate.ts](src/listeners/messageCreate.ts) |
| Interactions are routed by command name only, not by subcommand | The command maps subcommands to its own methods | [autothread.ts](src/commands/autothread.ts) |
| No typing for application config keys or state shape: custom `Config`/`State` classes can only be set through the global `Mel.Services` | `bot.config` is cast to `AppConfig`; the state is wrapped by a typed `StateStore` interface | [types.ts](src/types.ts), [watchlist.ts](src/services/watchlist.ts) |
| Loading commands from `commandsDir` does not await the imports (logged count is wrong, commands may load after `ready`) and only finds `.js` files | Commands are registered with `bot.commands.add()` | [index.ts](src/index.ts) |
| Listeners and commands only receive the bot: no way to inject application services | Services are built from the bot when needed (`watchlistOf(bot)`) | [watchlist.ts](src/services/watchlist.ts) |
| Prefix message commands (`!`) are enabled by default and log a warning for every unknown command | Disabled with `global.messageCommands: false` | [config.default.json](config.default.json) |
| No handling of process level errors | `unhandledRejection`, `SIGINT` and `SIGTERM` handlers in the bootstrap | [index.ts](src/index.ts) |
| No permission helpers for channels | Small helper listing the missing permissions | [permissions.ts](src/services/permissions.ts) |
| No test utilities (fake bot, in-memory state); the framework itself has no tests | Test helpers in this project | [test/helpers.ts](test/helpers.ts) |
| The list of discord.js events forwarded to hooks is hard-coded, with removed events (`rateLimit`, `apiRequest`…) and without recent ones | None needed for `messageCreate`, `guildDelete` and `channelDelete` | — |
| A numbered backup of the state is written at every start and never rotated | None yet: old `state.json.bak.N` files can be deleted by hand | — |
| Guild slash commands are re-registered in every guild at each startup, and global commands are not supported | None needed at this bot's scale | — |
