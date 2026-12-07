import { Discord, type Mel } from 'discord-mel'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AutothreadCommand from '../src/commands/autothread.js'
import { Watchlist } from '../src/services/watchlist.js'
import { testBot } from './helpers.js'

const { ChannelType, PermissionFlagsBits } = Discord

function fakeChannel(id: string, type: Discord.ChannelType = ChannelType.GuildText, permissions = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.CreatePublicThreads]) {
	return {
		id,
		type,
		name: `channel-${id}`,
		permissionsFor: () => new Discord.PermissionsBitField(permissions),
		toString: () => `<#${id}>`,
	}
}

const channels = new Map<string, ReturnType<typeof fakeChannel> & { defaultAutoArchiveDuration?: number }>([
	['c1', fakeChannel('c1')],
	['c2', fakeChannel('c2', ChannelType.GuildText, [])],
	['c3', { ...fakeChannel('c3'), defaultAutoArchiveDuration: 10080 }],
])

/** A mocked chat input interaction in guild g1 */
function fakeInteraction(subcommand: string, values: Record<string, unknown> = {}) {
	const reply = vi.fn(async () => ({}))
	// Run from channel c1, unless the test sets `here` (null for a channel the bot cannot see)
	const here = 'here' in values ? values.here : channels.get('c1')
	const interaction = {
		isChatInputCommand: () => true,
		inCachedGuild: () => true,
		guildId: 'g1',
		channelId: (here as { id: string } | null)?.id ?? 'hidden',
		channel: here,
		guild: { channels: { cache: channels }, members: { me: { id: 'bot' } } },
		member: { displayName: 'Ada' },
		options: {
			getSubcommand: () => subcommand,
			getSubcommandGroup: () => null,
			getChannel: (name: string) => values[name] ?? null,
			getString: (name: string) => values[name] ?? null,
			getInteger: (name: string) => values[name] ?? null,
			getBoolean: (name: string) => values[name] ?? null,
		},
		reply,
	}
	return { interaction: interaction as unknown as Discord.CommandInteraction, reply }
}

/** The choices suggested while typing the channel of /autothread remove in guild g1 */
async function suggest(command: AutothreadCommand, typed: string) {
	const respond = vi.fn(async () => {})
	const interaction = {
		inCachedGuild: () => true,
		guildId: 'g1',
		guild: { channels: { cache: channels } },
		options: { getSubcommand: () => 'remove', getFocused: () => typed },
		respond,
	}
	await command.onAutocompleteInteraction(interaction as unknown as Discord.AutocompleteInteraction)
	return (respond.mock.calls[0] as unknown as [unknown[]])[0]
}

async function run(command: AutothreadCommand, subcommand: string, values: Record<string, unknown> = {}) {
	const { interaction, reply } = fakeInteraction(subcommand, values)
	await command.onCommandInteraction(interaction)
	return (reply.mock.calls[0] as unknown as [{ content: string }])[0].content
}

describe('AutothreadCommand', () => {
	let bot: Mel
	let command: AutothreadCommand

	beforeEach(() => {
		bot = testBot({ defaults: { autoArchiveDuration: 4320 } })
		command = new AutothreadCommand('AutothreadCommand', bot)
	})

	it('declares the slash command with its subcommands', () => {
		const [json] = [...command.applicationCommands].map(builder => builder.toJSON())
		expect(json).toMatchObject({ name: 'autothread', default_member_permissions: String(PermissionFlagsBits.ManageChannels), contexts: [Discord.InteractionContextType.Guild] })
		const subcommands = (json as { options: { name: string; options?: { name: string; required?: boolean }[] }[] }).options
		expect(subcommands.map(option => option.name)).toEqual(['add', 'remove', 'list', 'preview'])
		// Channels default to the current one
		for (const subcommand of subcommands) {
			expect(subcommand.options?.find(option => option.name === 'channel')?.required ?? false).toBe(false)
		}
	})

	it('adds a channel with the given options', async () => {
		const content = await run(command, 'add', { channel: channels.get('c1'), template: '{content}', archive: 60, greeting: 'Hi' })
		expect(content).toContain('Watching <#c1>')
		expect(bot.services.require(Watchlist).get('g1', 'c1')).toEqual({ nameTemplate: '{content}', autoArchiveDuration: 60, greeting: 'Hi', ignoreRoles: [], mediaOnly: false })
	})

	it('updates options and resets them with "-"', async () => {
		await run(command, 'add', { channel: channels.get('c1'), template: '{content}', greeting: 'Hi' })
		await run(command, 'add', { channel: channels.get('c1'), template: '-', greeting: '-' })
		expect(bot.services.require(Watchlist).get('g1', 'c1')).toMatchObject({ nameTemplate: '{author} · {content}', autoArchiveDuration: 4320, greeting: null })
	})

	it('uses the channel archive setting unless a duration is chosen', async () => {
		const withoutDefaults = new AutothreadCommand('AutothreadCommand', testBot())
		expect(await run(withoutDefaults, 'add', { channel: channels.get('c1') })).toContain('archived after the channel setting')
		expect(await run(withoutDefaults, 'add', { channel: channels.get('c3') })).toContain('archived after 1 week (channel setting)')

		await run(command, 'add', { channel: channels.get('c1'), archive: 60 })
		expect(await run(command, 'add', { channel: channels.get('c1'), archive: 0 })).toContain('archived after the channel setting')
		expect(bot.services.require(Watchlist).get('g1', 'c1')?.autoArchiveDuration).toBeNull()
	})

	it.each([
		['forum', ChannelType.GuildForum],
		['thread', ChannelType.PublicThread],
	])('rejects %s channels', async (_, type) => {
		const content = await run(command, 'add', { channel: fakeChannel('f1', type) })
		expect(content).toContain('not supported')
		expect(bot.services.require(Watchlist).list('g1')).toEqual([])
	})

	it('removes a watched channel picked from the suggestions', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1')
		expect(await run(command, 'remove', { channel: 'c1' })).toBe('No longer watching <#c1>.')
		expect(bot.services.require(Watchlist).list('g1')).toEqual([])
		expect(await run(command, 'remove', { channel: 'c1' })).toContain('is not a watched channel')
	})

	it.each(['<#c1>', '#channel-c1', 'CHANNEL-C1'])('removes a watched channel typed as %s', async value => {
		await bot.services.require(Watchlist).add('g1', 'c1')
		expect(await run(command, 'remove', { channel: value })).toBe('No longer watching <#c1>.')
	})

	it('does not remove unwatched channels', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1')
		expect(await run(command, 'remove', { channel: 'c2' })).toContain('is not a watched channel')
		expect(bot.services.require(Watchlist).list('g1')).toHaveLength(1)
	})

	it('watches a channel for media only', async () => {
		const content = await run(command, 'add', { channel: channels.get('c1'), 'media-only': true })
		expect(content).toContain(', media only')
		expect(content).not.toContain('⚠️')
		expect(bot.services.require(Watchlist).get('g1', 'c1')?.mediaOnly).toBe(true)

		await run(command, 'add', { channel: channels.get('c1'), greeting: 'Hi' })
		expect(bot.services.require(Watchlist).get('g1', 'c1')?.mediaOnly).toBe(true)
		await run(command, 'add', { channel: channels.get('c1'), 'media-only': false })
		expect(bot.services.require(Watchlist).get('g1', 'c1')?.mediaOnly).toBe(false)
	})

	it('flags media-only channels without the Message Content intent', async () => {
		const botWithoutIntent = testBot({}, { intents: [] })
		const commandWithoutIntent = new AutothreadCommand('AutothreadCommand', botWithoutIntent)
		const content = await run(commandWithoutIntent, 'add', { channel: channels.get('c1'), 'media-only': true })
		expect(content).toContain('media only needs the Message Content intent')
	})

	it('applies to the current channel when no channel is given', async () => {
		expect(await run(command, 'add')).toContain('Watching <#c1>')
		expect(bot.services.require(Watchlist).get('g1', 'c1')).toBeDefined()
		expect(await run(command, 'preview', { text: 'Hello' })).toBe('A message in <#c1> would get the thread:\n> Ada · Hello')
		expect(await run(command, 'remove')).toBe('No longer watching <#c1>.')
		expect(await run(command, 'remove')).toBe('<#c1> is not a watched channel. Pick one from the suggestions, or see `/autothread list`.')
	})

	it('asks for a channel when the current one is not available', async () => {
		expect(await run(command, 'add', { here: null })).toContain('pick one with the `channel` option')
		expect(await run(command, 'preview', { here: null, text: 'Hello' })).toContain('pick one with the `channel` option')
		expect(bot.services.require(Watchlist).list('g1')).toEqual([])
	})

	it('rejects the current channel when it is a thread', async () => {
		expect(await run(command, 'add', { here: fakeChannel('t1', ChannelType.PublicThread) })).toContain('not supported')
	})

	it('suggests only the watched channels when removing', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1')
		await bot.services.require(Watchlist).add('g1', 'gone')
		expect(await suggest(command, '')).toEqual([
			{ name: '#channel-c1', value: 'c1' },
			{ name: 'Unknown channel (gone)', value: 'gone' },
		])
		expect(await suggest(command, '#CHANNEL-')).toEqual([{ name: '#channel-c1', value: 'c1' }])
		expect(await suggest(command, 'nothing')).toEqual([])
	})

	it('suggests at most 25 channels', async () => {
		for (let i = 0; i < 30; ++i) await bot.services.require(Watchlist).add('g1', `x${i}`)
		expect(await suggest(command, '')).toHaveLength(25)
	})

	it('lists channels and flags missing permissions', async () => {
		expect(await run(command, 'list')).toContain('No channel is watched')

		await bot.services.require(Watchlist).add('g1', 'c1')
		await bot.services.require(Watchlist).add('g1', 'c2')
		await bot.services.require(Watchlist).add('g1', 'gone')
		const lines = (await run(command, 'list')).split('\n')
		expect(lines).toHaveLength(3)
		expect(lines[0]).not.toContain('⚠️')
		expect(lines[1]).toContain('missing permissions: ViewChannel, ReadMessageHistory, CreatePublicThreads')
		expect(lines[2]).toContain('channel not found')
	})

	it('previews the thread name of a message', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1', { nameTemplate: '{channel}: {content}' })
		expect(await run(command, 'preview', { channel: channels.get('c1'), text: '**Help** <@1>' })).toContain('> channel-c1: Help')
		expect(await run(command, 'preview', { channel: channels.get('c2'), text: 'Hello' })).toContain('> Ada · Hello')
	})
})
