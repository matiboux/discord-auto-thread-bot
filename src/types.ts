/** Thread auto-archive durations accepted by Discord, in minutes */
export const ARCHIVE_DURATIONS = [60, 1440, 4320, 10080] as const
export type ArchiveDuration = (typeof ARCHIVE_DURATIONS)[number]

/** Options of a watched channel */
export interface ChannelOptions {
	nameTemplate: string
	/** Inactivity before Discord hides the thread, null to use the channel's setting */
	autoArchiveDuration: ArchiveDuration | null
	greeting: string | null
	ignoreRoles: string[]
	/** Only open threads under messages with an image or a video */
	mediaOnly: boolean
}

/** Per-guild state, persisted by discord-mel in the state file */
export interface GuildState {
	channels: Record<string, ChannelOptions>
}

// Application keys of config.json and shape of the state, declared on discord-mel's types
// so that bot.config and bot.state.db are typed everywhere
declare module 'discord-mel' {
	interface AbstractConfig {
		/** Options of newly watched channels */
		defaults?: Partial<ChannelOptions>
		/** Guild ID → channel IDs, seeded into the state on first start */
		bootstrapChannels?: Record<string, string[]>
		/** Seconds to wait after a message is posted before opening its thread, 0 to open it at once */
		threadDelay?: number
	}

	interface IBaseDB {
		guilds?: Record<string, GuildState>
	}
}
