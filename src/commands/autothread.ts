import { AbstractCommand, Discord, type Mel } from 'discord-mel'

import { missingPermissions } from '../services/permissions.js'
import { renderThreadName } from '../services/threadName.js'
import { Watchlist } from '../services/watchlist.js'
import type { ArchiveDuration, ChannelOptions } from '../types.js'

const { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits } = Discord

const SUPPORTED_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const
const ARCHIVE_LABELS: Record<ArchiveDuration, string> = { 60: '1 hour', 1440: '1 day', 4320: '3 days', 10080: '1 week' }
const RESET = '-'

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
		const channel = (option: Discord.SlashCommandChannelOption) =>
			option.setName('channel').setDescription('Channel').setRequired(true)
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
						.addChoices(...Object.entries(ARCHIVE_LABELS).map(([value, name]) => ({ name, value: Number(value) }))))
					.addStringOption(option => option.setName('greeting').setMaxLength(2000)
						.setDescription(`Message posted in each new thread ("${RESET}" for none)`)))
				.addSubcommand(sub => sub.setName('remove').setDescription('Stop watching a channel').addChannelOption(channel))
				.addSubcommand(sub => sub.setName('list').setDescription('Show watched channels and their options'))
				.addSubcommand(sub => sub.setName('preview').setDescription('Show the thread name a message would get')
					.addChannelOption(channel)
					.addStringOption(option => option.setName('text').setDescription('Message text').setRequired(true))),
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
		const channel = interaction.options.getChannel('channel', true)
		if (!SUPPORTED_CHANNEL_TYPES.some(type => type === channel.type)) {
			return `${channel} is not supported: only text and announcement channels can be watched.`
		}

		const watchlist = this.bot.services.require(Watchlist)
		const template = interaction.options.getString('template')
		const greeting = interaction.options.getString('greeting')
		const options = await watchlist.add(interaction.guildId, channel.id, {
			nameTemplate: template === RESET ? watchlist.defaults.nameTemplate : (template ?? undefined),
			autoArchiveDuration: (interaction.options.getInteger('archive') as ArchiveDuration | null) ?? undefined,
			greeting: greeting === RESET ? null : (greeting ?? undefined),
		})

		return `Watching ${channel}.\n${describe(channel.id, options, interaction.guild)}`
	}

	private async remove(interaction: CachedChatInput): Promise<string> {
		const channel = interaction.options.getChannel('channel', true)
		const removed = await this.bot.services.require(Watchlist).remove(interaction.guildId, channel.id)
		return removed ? `No longer watching ${channel}.` : `${channel} is not watched.`
	}

	private async list(interaction: CachedChatInput): Promise<string> {
		const channels = this.bot.services.require(Watchlist).list(interaction.guildId)
		if (channels.length === 0) {
			return 'No channel is watched yet. Use `/autothread add` to watch one.'
		}
		return channels.map(([channelId, options]) => describe(channelId, options, interaction.guild)).join('\n')
	}

	private async preview(interaction: CachedChatInput): Promise<string> {
		const channel = interaction.options.getChannel('channel', true)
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

/** One line per watched channel, flagging the ones where the bot lacks permissions */
function describe(channelId: string, options: ChannelOptions, guild: Discord.Guild): string {
	const channel = guild.channels.cache.get(channelId)
	const me = guild.members.me
	const missing = channel && me ? missingPermissions(channel.permissionsFor(me), options.greeting !== null) : []
	const warning = !channel
		? ' ⚠️ channel not found'
		: missing.length > 0
			? ` ⚠️ missing permissions: ${missing.join(', ')}`
			: ''

	const greeting = options.greeting ? `greeting “${options.greeting.slice(0, 50)}”` : 'no greeting'
	return `- <#${channelId}>: \`${options.nameTemplate}\`, archived after ${ARCHIVE_LABELS[options.autoArchiveDuration]}, ${greeting}${warning}`
}

/** Keep replies within Discord's 2000 characters message limit */
function truncate(content: string): string {
	return content.length <= 2000 ? content : `${content.slice(0, 1999)}…`
}
