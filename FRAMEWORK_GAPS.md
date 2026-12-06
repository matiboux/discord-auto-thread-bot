# discord-mel framework gaps

What this bot needed from discord-mel 1.8.1 and did not find. This list is input to the mel roadmap.

Until a release ships the fixes below, the bot depends on a build of the framework vendored in
[vendor/](vendor/README.md).

## Fixed in the framework (pending review and release)

Each fix is a separate branch of the discord-mel repository, meant to be squash-merged on its own.

| Gap | Impact on this bot | Branch |
| --- | --- | --- |
| js-yaml 5 has no default export, so importing discord-mel crashes at startup | Bot cannot start at all | `fix/js-yaml-5-import` |
| `serialize` crashes on `null`; `unserialize` turns `null` and arrays into `{}` | `"greeting": null` and `ignoreRoles` are corrupted in config and state | `fix/unserialize-null-arrays` |
| `setState` does not await `save`, so save errors are unhandled rejections | State changes can be lost silently | `fix/state-await-save` |
| The state file's directory is not created | Crash on first save with `stateFile: "data/state.json"` | `fix/state-create-directory` |
| State backups are written with `JSON.stringify`, losing `Map` based data | Incomplete backups | `fix/state-backup-serialize` |
| A throwing or rejecting hook callback is unhandled and stops the next callbacks | One failing listener breaks the others, or the process | `fix/hook-callback-errors` |
| Replies use the deprecated `ephemeral` option | discord.js deprecation warnings | `fix/ephemeral-message-flags` |
| A failing command replies "You are not allowed…", and the reply fails if it was already deferred | Wrong error message for users | `fix/command-error-reply` (based on `fix/ephemeral-message-flags`) |
| Slash commands are registered only in guilds known at startup; an unbound `logger.warn` crashes on fetch errors | `/autothread` is missing in guilds joined after startup | `feat/register-commands-on-guild-join` |
| `AbstractEventSubscriber` and its types are not exported | Listeners cannot be written as subscribers | `feat/export-event-subscriber` |
| `applicationCommands` only accepts a plain `SlashCommandBuilder`, not one with subcommands | Type error on `/autothread`'s subcommands | `fix/application-command-builder-types` |
| No environment variables in `config.json` | Token would have to be written in the file | `feat/config-env-vars` |
| No `Bot` export (despite the README), intents are a second constructor argument, `absPath` is required | Spec's `new Bot({ appPath, configFile, intents })` is not possible | `feat/bot-options` |
| No way to request a privileged intent only when it is enabled | Login fails without Message Content enabled | `feat/optional-privileged-intents` (based on `feat/bot-options`) |
| Listens to the deprecated `ready` event, renamed `clientReady` (removed in discord.js v15) | Deprecation warning at startup | `fix/client-ready-event` |
| `start()` without a token rejects with no error and no log | Silent failure when `DISCORD_TOKEN` is unset | `fix/start-missing-token-error` |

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
