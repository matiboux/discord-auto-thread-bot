import type { Mel } from 'discord-mel'

import { type AppConfig, ARCHIVE_DURATIONS, type BotState, type ChannelOptions } from '../types.js'
import { DEFAULT_TEMPLATE } from './threadName.js'

export const DEFAULT_CHANNEL_OPTIONS: ChannelOptions = {
	nameTemplate: DEFAULT_TEMPLATE,
	autoArchiveDuration: 1440,
	greeting: null,
	ignoreRoles: [],
}

type StateDB = Partial<BotState> & Record<string, unknown>

/** The part of discord-mel's state (AbstractState) the watchlist relies on */
export interface StateStore {
	readonly db: StateDB
	setState(callback: (db: StateDB) => void): Promise<void>
}

/**
 * Per-guild list of watched channels and their options,
 * read from and written to discord-mel's persisted state.
 */
export class Watchlist {
	/** Options of newly watched channels */
	public readonly defaults: ChannelOptions

	public constructor(
		private readonly state: StateStore,
		defaults: Partial<ChannelOptions> = {},
	) {
		this.defaults = normalize(defaults, DEFAULT_CHANNEL_OPTIONS)
	}

	public get(guildId: string, channelId: string): ChannelOptions | undefined {
		return this.state.db.guilds?.[guildId]?.channels[channelId]
	}

	public list(guildId: string): [channelId: string, options: ChannelOptions][] {
		return Object.entries(this.state.db.guilds?.[guildId]?.channels ?? {})
	}

	/** Watch a channel, or update the options of a watched one */
	public async add(guildId: string, channelId: string, options: Partial<ChannelOptions> = {}): Promise<ChannelOptions> {
		const channelOptions = normalize(options, this.get(guildId, channelId) ?? this.defaults)
		await this.state.setState(db => {
			db.guilds ??= {}
			db.guilds[guildId] ??= { channels: {} }
			db.guilds[guildId].channels[channelId] = channelOptions
		})
		return channelOptions
	}

	/** Stop watching a channel, returns whether it was watched */
	public async remove(guildId: string, channelId: string): Promise<boolean> {
		if (!this.get(guildId, channelId)) return false
		await this.state.setState(db => {
			delete db.guilds?.[guildId]?.channels[channelId]
		})
		return true
	}

	/** Forget everything about a guild, returns whether it had any state */
	public async removeGuild(guildId: string): Promise<boolean> {
		if (!this.state.db.guilds?.[guildId]) return false
		await this.state.setState(db => {
			delete db.guilds?.[guildId]
		})
		return true
	}

	/**
	 * Watch the given channels with default options, for guilds not in the state yet.
	 * Returns the number of channels added.
	 */
	public async seed(bootstrapChannels: Record<string, string[]>): Promise<number> {
		let added = 0
		for (const [guildId, channelIds] of Object.entries(bootstrapChannels)) {
			if (this.state.db.guilds?.[guildId]) continue
			for (const channelId of channelIds) {
				await this.add(guildId, channelId)
				++added
			}
		}
		return added
	}
}

/** Fill missing or invalid options from the base options */
function normalize(options: Partial<ChannelOptions>, base: ChannelOptions): ChannelOptions {
	const pick = <K extends keyof ChannelOptions>(key: K, isValid: (value: unknown) => boolean): ChannelOptions[K] =>
		options[key] !== undefined && isValid(options[key]) ? (options[key] as ChannelOptions[K]) : base[key]

	return {
		nameTemplate: pick('nameTemplate', value => typeof value === 'string' && value.trim() !== ''),
		autoArchiveDuration: pick('autoArchiveDuration', value =>
			ARCHIVE_DURATIONS.includes(value as ChannelOptions['autoArchiveDuration']),
		),
		greeting: pick('greeting', value => value === null || (typeof value === 'string' && value.trim() !== '')),
		ignoreRoles: [...pick('ignoreRoles', value => Array.isArray(value))],
	}
}

/** The watchlist of a bot, with the defaults from its config.json */
export function watchlistOf(bot: Mel): Watchlist {
	return new Watchlist(bot.state, (bot.config as AppConfig).defaults)
}
