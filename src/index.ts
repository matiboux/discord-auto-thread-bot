import fs from 'node:fs'
import path from 'node:path'

import { Bot, Discord } from 'discord-mel'

import AutothreadCommand from './commands/autothread.js'
import CleanupListener from './listeners/cleanup.js'
import MessageCreateListener from './listeners/messageCreate.js'
import { watchlistOf } from './services/watchlist.js'
import type { AppConfig } from './types.js'

const { GatewayIntentBits } = Discord

// Relative paths of the config (stateFile...) are resolved from the project root
const appPath = path.resolve(import.meta.dirname, '..')

const bot = new Bot({
	appPath,
	// MEL_CONFIG overrides the config path. Without a config.json, the committed defaults
	// are enough: the token comes from the DISCORD_TOKEN environment variable.
	configPath: process.env.MEL_CONFIG || undefined,
	configFile: fs.existsSync(path.join(appPath, 'config.json')) ? 'config.json' : 'config.default.json',
	intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
	// Privileged: only requested if enabled for the application in the developer portal
	optionalIntents: [GatewayIntentBits.MessageContent],
})

process.on('unhandledRejection', reason => {
	bot.logger.error(reason instanceof Error ? reason : new Error(String(reason)), 'Process')
})
for (const signal of ['SIGINT', 'SIGTERM']) {
	process.once(signal, () => {
		bot.client.destroy().finally(() => process.exit(0))
	})
}

bot.commands.add(AutothreadCommand)
bot.loadEventSubscriber(MessageCreateListener)
bot.loadEventSubscriber(CleanupListener)

const seeded = await watchlistOf(bot).seed((bot.config as AppConfig).bootstrapChannels ?? {})
if (seeded > 0) {
	bot.logger.info(`Watching ${seeded} channel(s) from bootstrapChannels`, 'AutoThread')
}

await bot.start().catch(() => process.exit(1))
