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

const channels = new Map([
	['c1', fakeChannel('c1')],
	['c2', fakeChannel('c2', ChannelType.GuildText, [])],
])

/** A mocked chat input interaction in guild g1 */
function fakeInteraction(subcommand: string, values: Record<string, unknown> = {}) {
	const reply = vi.fn(async () => ({}))
	const interaction = {
		isChatInputCommand: () => true,
		inCachedGuild: () => true,
		guildId: 'g1',
		guild: { channels: { cache: channels }, members: { me: { id: 'bot' } } },
		member: { displayName: 'Ada' },
		options: {
			getSubcommand: () => subcommand,
			getSubcommandGroup: () => null,
			getChannel: (name: string) => values[name] ?? null,
			getString: (name: string) => values[name] ?? null,
			getInteger: (name: string) => values[name] ?? null,
		},
		reply,
	}
	return { interaction: interaction as unknown as Discord.CommandInteraction, reply }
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
		expect((json as { options: { name: string }[] }).options.map(option => option.name)).toEqual(['add', 'remove', 'list', 'preview'])
	})

	it('adds a channel with the given options', async () => {
		const content = await run(command, 'add', { channel: channels.get('c1'), template: '{content}', archive: 60, greeting: 'Hi' })
		expect(content).toContain('Watching <#c1>')
		expect(bot.services.require(Watchlist).get('g1', 'c1')).toEqual({ nameTemplate: '{content}', autoArchiveDuration: 60, greeting: 'Hi', ignoreRoles: [] })
	})

	it('updates options and resets them with "-"', async () => {
		await run(command, 'add', { channel: channels.get('c1'), template: '{content}', greeting: 'Hi' })
		await run(command, 'add', { channel: channels.get('c1'), template: '-', greeting: '-' })
		expect(bot.services.require(Watchlist).get('g1', 'c1')).toMatchObject({ nameTemplate: '{author} · {content}', autoArchiveDuration: 4320, greeting: null })
	})

	it.each([
		['forum', ChannelType.GuildForum],
		['thread', ChannelType.PublicThread],
	])('rejects %s channels', async (_, type) => {
		const content = await run(command, 'add', { channel: fakeChannel('f1', type) })
		expect(content).toContain('not supported')
		expect(bot.services.require(Watchlist).list('g1')).toEqual([])
	})

	it('removes a channel', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1')
		expect(await run(command, 'remove', { channel: channels.get('c1') })).toContain('No longer watching')
		expect(await run(command, 'remove', { channel: channels.get('c1') })).toContain('is not watched')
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
