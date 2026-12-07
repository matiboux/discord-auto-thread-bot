import { Bot, Discord, type Mel } from 'discord-mel'

import { Watchlist } from '../src/services/watchlist.js'

interface TestBotOptions {
	/** Gateway intents granted to the bot, Message Content by default */
	intents?: Discord.GatewayIntentBits[]
	/** Application path, for a state file */
	appPath?: string
}

/**
 * A real discord-mel bot without config file, as in src/index.ts but not connected to Discord.
 * Its state is kept in memory, unless the config has a stateFile.
 */
export function testBot(config: Partial<Mel['config']> = {}, options: TestBotOptions = {}): Mel {
	const bot = new Bot({
		appPath: options.appPath,
		configFile: null,
		config,
		logLevel: 'FATAL',
		intents: options.intents ?? [Discord.GatewayIntentBits.MessageContent],
	})
	bot.loadService('watchlist', Watchlist, true)
	return bot
}

/** A Discord API error as thrown by discord.js's REST client */
export function apiError(code: number): Discord.DiscordAPIError {
	return new Discord.DiscordAPIError(
		{ code, message: `Error ${code}` },
		code,
		400,
		'POST',
		'/channels/c/messages/m/threads',
		{ body: undefined, files: undefined },
	)
}
