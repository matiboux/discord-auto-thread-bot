import { AbstractDB, AbstractState, Discord, type IBaseDB, type Mel } from 'discord-mel'
import { vi } from 'vitest'

import type { BotConfig } from '../src/types.js'

/** discord-mel's state, kept in memory (no state file) */
export class MemoryState extends AbstractState<IBaseDB> {
	protected initProperties(): void {
		this._db = new AbstractDB()
	}
}

/** The parts of a discord-mel bot used by listeners and commands */
export function fakeBot(
	config: BotConfig = {},
	intents: Discord.GatewayIntentBits[] = [Discord.GatewayIntentBits.MessageContent],
) {
	const bot = {
		state: new MemoryState(),
		config,
		logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
		client: { options: { intents: new Discord.IntentsBitField(intents) } },
	}
	return bot as typeof bot & Mel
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
