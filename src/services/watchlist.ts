import { AbstractService, type Mel } from 'discord-mel'

import { ARCHIVE_DURATIONS, type ArchiveDuration, type ChannelOptions } from '../types.js'
import { DEFAULT_TEMPLATE } from './threadName.js'

export const DEFAULT_CHANNEL_OPTIONS: ChannelOptions = {
	nameTemplate: DEFAULT_TEMPLATE,
	autoArchiveDuration: null,
	greeting: null,
	ignoreRoles: [],
	mediaOnly: false,
}

/**
 * Per-guild list of watched channels and their options,
 * read from and written to discord-mel's persisted state.
 * A discord-mel service: listeners and commands get it with bot.services.require(Watchlist).
 */
export class Watchlist extends AbstractService {
	/** Options of newly watched channels, from the config's defaults */
	public readonly defaults: ChannelOptions

	private readonly state: Mel['state']

	public constructor(name: string, _config?: unknown, bot?: Mel) {
		super(name, undefined, bot)
		if (!bot) throw new Error('The watchlist service needs a bot')

		this.state = bot.state
		this.defaults = normalize(bot.config.defaults ?? {}, DEFAULT_CHANNEL_OPTIONS)
	}

	// Options missing from the state (added in a later version) get the built-in defaults,
	// not the config's: changing the config defaults must not change watched channels
	public get(guildId: string, channelId: string): ChannelOptions | undefined {
		const stored = this.state.db.guilds?.[guildId]?.channels[channelId]
		return stored && normalize(stored, DEFAULT_CHANNEL_OPTIONS)
	}

	public list(guildId: string): [channelId: string, options: ChannelOptions][] {
		return Object.entries(this.state.db.guilds?.[guildId]?.channels ?? {}).map(([channelId, stored]) => [
			channelId,
			normalize(stored, DEFAULT_CHANNEL_OPTIONS),
		])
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
		autoArchiveDuration: pick(
			'autoArchiveDuration',
			value => value === null || ARCHIVE_DURATIONS.includes(value as ArchiveDuration),
		),
		greeting: pick('greeting', value => value === null || (typeof value === 'string' && value.trim() !== '')),
		ignoreRoles: [...pick('ignoreRoles', value => Array.isArray(value))],
		mediaOnly: pick('mediaOnly', value => typeof value === 'boolean'),
	}
}
