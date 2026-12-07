import { AbstractCommand, Discord, type Mel } from 'discord-mel'

import { missingPermissions } from '../services/permissions.js'
import { renderThreadName } from '../services/threadName.js'
import { Watchlist } from '../services/watchlist.js'
import type { ArchiveDuration, ChannelOptions } from '../types.js'

const { ChannelType, GatewayIntentBits, InteractionContextType, MessageFlags, PermissionFlagsBits } = Discord

const SUPPORTED_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const
const ARCHIVE_LABELS: Record<ArchiveDuration, string> = { 60: '1 hour', 1440: '1 day', 4320: '3 days', 10080: '1 week' }
const RESET = '-'
/** Value of the archive choice that uses the channel's setting */
const CHANNEL_SETTING = 0
/** Reply when no channel is given and the current one is not in the bot's cache */
const NO_CHANNEL = 'This channel is not available to the bot: pick one with the `channel` option.'
/** Discord shows at most 25 autocomplete choices */
const MAX_CHOICES = 25

type CachedChatInput = Discord.ChatInputCommandInteraction<'cached'>

/** /autothread add | remove | list | preview */
export default class AutothreadCommand extends AbstractCommand {
	public static override readonly enabled = true

	public constructor(id: string, bot: Mel) {
		super(id, bot)

		this.name = 'autothread'
		this.description = 'Open a thread under every new message in watched channels'
		this.guildOnly = true
		this.permissions = new Discord.PermissionsBitField(PermissionFlagsBits.ManageChannels)

		// discord-mel registers this slash command globally (commandsScope in the config):
		// it is available in every guild, including the ones joined later, but not in DMs
		// Channel options are optional: the command applies to the channel it is run in by default
		const channel = (option: Discord.SlashCommandChannelOption) =>
			option.setName('channel').setDescription('Channel, this one by default')
		this.applicationCommands.add(
			new Discord.SlashCommandBuilder()
				.setName(this.name)
				.setDescription(this.description)
				.setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
				.setContexts(InteractionContextType.Guild)
				.addSubcommand(sub => sub.setName('add').setDescription('Watch a channel, or update its options')
					.addChannelOption(option => channel(option).addChannelTypes(...SUPPORTED_CHANNEL_TYPES))
					.addStringOption(option => option.setName('template').setMaxLength(100)
						.setDescription(`Thread name with {author} {content} {date} {channel} ("${RESET}" for the default)`))
					.addIntegerOption(option => option.setName('archive').setDescription('Hide threads after this inactivity')
						.addChoices(
							{ name: 'Channel setting', value: CHANNEL_SETTING },
							...Object.entries(ARCHIVE_LABELS).map(([value, name]) => ({ name, value: Number(value) })),
						))
					.addStringOption(option => option.setName('greeting').setMaxLength(2000)
						.setDescription(`Message posted in each new thread ("${RESET}" for none)`))
					.addBooleanOption(option => option.setName('media-only')
						.setDescription('Only open threads under messages with an image or a video')))
				// Autocompleted from the watched channels: channel options cannot be autocompleted or filtered
				.addSubcommand(sub => sub.setName('remove').setDescription('Stop watching a channel')
					.addStringOption(option => option.setName('channel').setDescription('Watched channel, this one by default')
						.setAutocomplete(true)))
				.addSubcommand(sub => sub.setName('list').setDescription('Show watched channels and their options'))
				.addSubcommand(sub => sub.setName('preview').setDescription('Show the thread name a message would get')
					// Discord requires required options before optional ones
					.addStringOption(option => option.setName('text').setDescription('Message text').setRequired(true))
					.addChannelOption(channel)),
		)

		// discord-mel routes each subcommand to its handler. The command is guildOnly,
		// so interactions from outside a guild never reach them.
		this.addSubcommandHandler<CachedChatInput>('add', interaction => this.reply(interaction, this.add(interaction)))
		this.addSubcommandHandler<CachedChatInput>('remove', interaction => this.reply(interaction, this.remove(interaction)))
		this.addSubcommandHandler<CachedChatInput>('list', interaction => this.reply(interaction, this.list(interaction)))
		this.addSubcommandHandler<CachedChatInput>('preview', interaction => this.reply(interaction, this.preview(interaction)))
	}

	/** Replies privately with the text returned by a subcommand */
	private async reply(interaction: CachedChatInput, content: Promise<string>): Promise<void> {
		await interaction.reply({ content: truncate(await content), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } })
	}

	private async add(interaction: CachedChatInput): Promise<string> {
		const channel = interaction.options.getChannel('channel') ?? interaction.channel
		if (!channel) return NO_CHANNEL
		if (!SUPPORTED_CHANNEL_TYPES.some(type => type === channel.type)) {
			return `${channel} is not supported: only text and announcement channels can be watched.`
		}

		const watchlist = this.bot.services.require(Watchlist)
		const template = interaction.options.getString('template')
		const greeting = interaction.options.getString('greeting')
		const archive = interaction.options.getInteger('archive')
		const options = await watchlist.add(interaction.guildId, channel.id, {
			nameTemplate: template === RESET ? watchlist.defaults.nameTemplate : (template ?? undefined),
			autoArchiveDuration: archive === CHANNEL_SETTING ? null : ((archive as ArchiveDuration | null) ?? undefined),
			greeting: greeting === RESET ? null : (greeting ?? undefined),
			mediaOnly: interaction.options.getBoolean('media-only') ?? undefined,
		})

		return `Watching ${channel}.\n${describe(channel.id, options, interaction.guild, this.hasMessageContent())}`
	}

	/** Without the Message Content intent, the bot does not see the attachments of messages */
	private hasMessageContent(): boolean {
		return this.bot.client.options.intents.has(GatewayIntentBits.MessageContent)
	}

	/** Suggests the watched channels of the guild for /autothread remove, filtered by the typed text */
	public override async onAutocompleteInteraction(interaction: Discord.AutocompleteInteraction): Promise<void> {
		if (!interaction.inCachedGuild() || interaction.options.getSubcommand() !== 'remove') return

		const typed = interaction.options.getFocused().replace(/^#/, '').toLowerCase()
		const choices = this.bot.services
			.require(Watchlist)
			.list(interaction.guildId)
			.map(([channelId]) => ({ name: channelLabel(channelId, interaction.guild), value: channelId }))
			.filter(choice => choice.name.toLowerCase().includes(typed) || choice.value.startsWith(typed))
		await interaction.respond(choices.slice(0, MAX_CHOICES))
	}

	private async remove(interaction: CachedChatInput): Promise<string> {
		// The value is a channel ID when picked from the suggestions, else the typed text
		const value = interaction.options.getString('channel')?.trim() || `<#${interaction.channelId}>`
		const watchlist = this.bot.services.require(Watchlist)
		const channelId = resolveWatchedChannel(value, watchlist.list(interaction.guildId).map(([id]) => id), interaction.guild)
		if (!channelId) {
			return `${value.startsWith('<#') ? value : `\`${value}\``} is not a watched channel. Pick one from the suggestions, or see \`/autothread list\`.`
		}

		await watchlist.remove(interaction.guildId, channelId)
		return `No longer watching <#${channelId}>.`
	}

	private async list(interaction: CachedChatInput): Promise<string> {
		const channels = this.bot.services.require(Watchlist).list(interaction.guildId)
		if (channels.length === 0) {
			return 'No channel is watched yet. Use `/autothread add` to watch one.'
		}
		return channels.map(([channelId, options]) => describe(channelId, options, interaction.guild, this.hasMessageContent())).join('\n')
	}

	private async preview(interaction: CachedChatInput): Promise<string> {
		const channel = interaction.options.getChannel('channel') ?? interaction.channel
		if (!channel) return NO_CHANNEL
		const watchlist = this.bot.services.require(Watchlist)
		const options = watchlist.get(interaction.guildId, channel.id) ?? watchlist.defaults
		const name = renderThreadName(options.nameTemplate, {
			author: interaction.member.displayName,
			content: interaction.options.getString('text', true),
			date: new Date(),
			channel: channel.name,
		})
		return `A message in ${channel} would get the thread:\n> ${name}`
	}
}

/** One line per watched channel, flagging the ones where the bot cannot open threads */
function describe(channelId: string, options: ChannelOptions, guild: Discord.Guild, hasMessageContent: boolean): string {
	const channel = guild.channels.cache.get(channelId)
	const me = guild.members.me
	const missing = channel && me ? missingPermissions(channel.permissionsFor(me), options.greeting !== null) : []
	const warning = !channel
		? ' ⚠️ channel not found'
		: missing.length > 0
			? ` ⚠️ missing permissions: ${missing.join(', ')}`
			: options.mediaOnly && !hasMessageContent
				? ' ⚠️ media only needs the Message Content intent: no threads are opened'
				: ''

	const greeting = options.greeting ? `greeting “${options.greeting.slice(0, 50)}”` : 'no greeting'
	const archive = options.autoArchiveDuration !== null
		? ARCHIVE_LABELS[options.autoArchiveDuration]
		: channel && 'defaultAutoArchiveDuration' in channel && channel.defaultAutoArchiveDuration
			? `${ARCHIVE_LABELS[channel.defaultAutoArchiveDuration as ArchiveDuration]} (channel setting)`
			: 'the channel setting'
	const media = options.mediaOnly ? ', media only' : ''
	return `- <#${channelId}>: \`${options.nameTemplate}\`, archived after ${archive}, ${greeting}${media}${warning}`
}

/** Name of a watched channel in autocomplete choices, which are limited to 100 characters */
function channelLabel(channelId: string, guild: Discord.Guild): string {
	const channel = guild.channels.cache.get(channelId)
	return channel ? `#${channel.name}`.slice(0, 100) : `Unknown channel (${channelId})`
}

/** The watched channel matching an ID, a channel mention or a channel name, if any */
function resolveWatchedChannel(value: string, watchedIds: string[], guild: Discord.Guild): string | undefined {
	const id = value.match(/^<#([^>]+)>$/)?.[1] ?? value
	if (watchedIds.includes(id)) return id

	const name = value.replace(/^#/, '').toLowerCase()
	return watchedIds.find(channelId => guild.channels.cache.get(channelId)?.name.toLowerCase() === name)
}

/** Keep replies within Discord's 2000 characters message limit */
function truncate(content: string): string {
	return content.length <= 2000 ? content : `${content.slice(0, 1999)}…`
}
