import type { AbstractConfig } from 'discord-mel'

/** Thread auto-archive durations accepted by Discord, in minutes */
export const ARCHIVE_DURATIONS = [60, 1440, 4320, 10080] as const
export type ArchiveDuration = (typeof ARCHIVE_DURATIONS)[number]

/** Options of a watched channel */
export interface ChannelOptions {
	nameTemplate: string
	autoArchiveDuration: ArchiveDuration
	greeting: string | null
	ignoreRoles: string[]
}

/** Per-guild state, persisted by discord-mel in the state file */
export interface GuildState {
	channels: Record<string, ChannelOptions>
}

export interface BotState {
	guilds: Record<string, GuildState>
}

/** Application keys of config.json, next to discord-mel's own keys (token, stateFile...) */
export interface BotConfig {
	defaults?: Partial<ChannelOptions>
	/** Guild ID → channel IDs, seeded into the state on first start */
	bootstrapChannels?: Record<string, string[]>
}

export type AppConfig = AbstractConfig & BotConfig
