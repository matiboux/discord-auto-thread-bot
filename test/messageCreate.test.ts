import { Discord, type Mel } from 'discord-mel'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MessageCreateListener from '../src/listeners/messageCreate.js'
import { Watchlist } from '../src/services/watchlist.js'
import { apiError, testBot } from './helpers.js'

const { PermissionFlagsBits, RESTJSONErrorCodes } = Discord
// Every permission but Administrator, which would imply the others
const ALL_PERMISSIONS = Object.values(PermissionFlagsBits).filter(bit => bit !== PermissionFlagsBits.Administrator)

/** A mocked discord.js Message, posted by a user in the watched channel c1 of guild g1 */
function fakeMessage(overrides: Record<string, unknown> = {}) {
	const thread = { id: 't1', send: vi.fn(async () => ({})) }
	const message = {
		inGuild: () => true,
		guildId: 'g1',
		channelId: 'c1',
		author: { bot: false, displayName: 'ada_user' },
		member: { displayName: 'Ada', roles: { cache: { hasAny: (...ids: string[]) => ids.includes('muted') } } },
		webhookId: null,
		system: false,
		hasThread: false,
		content: 'How do I **deploy**?\nMore details',
		createdAt: new Date('2026-12-01T10:00:00Z'),
		guild: { members: { me: { id: 'bot' } } },
		channel: { name: 'help', permissionsFor: () => new Discord.PermissionsBitField(ALL_PERMISSIONS) },
		attachments: new Discord.Collection(),
		embeds: [],
		startThread: vi.fn(async () => thread),
		// Fetching again returns the message as is, unless a test overrides it
		fetch: vi.fn(async (): Promise<unknown> => message),
		...overrides,
	}
	return { message: message as unknown as Discord.Message, startThread: message.startThread, thread }
}

describe('MessageCreateListener', () => {
	let bot: Mel
	let listener: MessageCreateListener

	beforeEach(async () => {
		bot = testBot({ threadDelay: 0 })
		vi.spyOn(bot.logger, 'warn')
		vi.spyOn(bot.logger, 'error')
		listener = new MessageCreateListener(bot)
		await bot.services.require(Watchlist).add('g1', 'c1', { autoArchiveDuration: 60 })
	})

	it('creates a thread named from the template', async () => {
		const { message, startThread, thread } = fakeMessage()
		await listener.onMessageCreate(message)
		expect(startThread).toHaveBeenCalledWith({ name: 'Ada · How do I deploy?', autoArchiveDuration: 60 })
		expect(thread.send).not.toHaveBeenCalled()
	})

	it('leaves the archive duration to the channel setting by default', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1', { autoArchiveDuration: null })
		const { message, startThread } = fakeMessage()
		await listener.onMessageCreate(message)
		expect(startThread).toHaveBeenCalledWith({ name: 'Ada · How do I deploy?', autoArchiveDuration: undefined })
	})

	it('posts the greeting in the new thread when configured', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1', { greeting: 'Welcome!' })
		const { message, thread } = fakeMessage()
		await listener.onMessageCreate(message)
		expect(thread.send).toHaveBeenCalledWith({ content: 'Welcome!', allowedMentions: { parse: [] } })
	})

	it('falls back to author and date for messages without content', async () => {
		const { message, startThread } = fakeMessage({ content: '' })
		await listener.onMessageCreate(message)
		expect(startThread).toHaveBeenCalledWith({ name: 'Ada · 2026-12-01', autoArchiveDuration: 60 })
	})

	describe.each([
		['not in a guild', { inGuild: () => false }],
		['from a bot', { author: { bot: true, displayName: 'bot' } }],
		['from a webhook', { webhookId: 'w1' }],
		['a system message', { system: true }],
		['in an unwatched channel', { channelId: 'c2' }],
		['in an unwatched guild', { guildId: 'g2' }],
		['already with a thread', { hasThread: true }],
		['from a member with an ignored role', {}],
	])('ignores a message %s', (rule, overrides) => {
		it('without creating a thread', async () => {
			if (rule === 'from a member with an ignored role') {
				await bot.services.require(Watchlist).add('g1', 'c1', { ignoreRoles: ['muted'] })
			}
			const { message, startThread } = fakeMessage(overrides)
			await listener.onMessageCreate(message)
			expect(startThread).not.toHaveBeenCalled()
		})
	})

	it('skips and logs a message when a permission is missing', async () => {
		const permissions = ALL_PERMISSIONS.filter(permission => permission !== PermissionFlagsBits.CreatePublicThreads)
		const { message, startThread } = fakeMessage({
			channel: { name: 'help', permissionsFor: () => new Discord.PermissionsBitField(permissions) },
		})
		await listener.onMessageCreate(message)
		expect(startThread).not.toHaveBeenCalled()
		expect(bot.logger.warn).toHaveBeenCalledWith(
			'Missing permissions in guild g1, channel c1: CreatePublicThreads',
			'AutoThread',
		)
	})

	it('creates the thread but skips the greeting without Send Messages in Threads', async () => {
		await bot.services.require(Watchlist).add('g1', 'c1', { greeting: 'Welcome!' })
		const permissions = ALL_PERMISSIONS.filter(permission => permission !== PermissionFlagsBits.SendMessagesInThreads)
		const { message, startThread, thread } = fakeMessage({
			channel: { name: 'help', permissionsFor: () => new Discord.PermissionsBitField(permissions) },
		})
		await listener.onMessageCreate(message)
		expect(startThread).toHaveBeenCalled()
		expect(thread.send).not.toHaveBeenCalled()
		expect(bot.logger.warn).toHaveBeenCalled()
	})

	it('ignores a thread created by someone else at the same moment', async () => {
		const { message } = fakeMessage({
			startThread: vi.fn(async () => {
				throw apiError(RESTJSONErrorCodes.ThreadAlreadyCreatedForMessage)
			}),
		})
		await listener.onMessageCreate(message)
		expect(bot.logger.warn).not.toHaveBeenCalled()
		expect(bot.logger.error).not.toHaveBeenCalled()
	})

	it('logs permission errors returned by Discord', async () => {
		const { message } = fakeMessage({
			startThread: vi.fn(async () => {
				throw apiError(RESTJSONErrorCodes.MissingPermissions)
			}),
		})
		await listener.onMessageCreate(message)
		expect(bot.logger.warn).toHaveBeenCalledWith(expect.stringContaining('guild g1, channel c1'), 'AutoThread')
	})

	it('logs other errors without throwing', async () => {
		const { message } = fakeMessage({
			startThread: vi.fn(async () => {
				throw new Error('network down')
			}),
		})
		await expect(listener.onMessageCreate(message)).resolves.toBeUndefined()
		expect(bot.logger.error).toHaveBeenCalled()
	})

	describe('in a media-only channel', () => {
		beforeEach(async () => {
			await bot.services.require(Watchlist).add('g1', 'c1', { mediaOnly: true })
		})

		const attachment = (contentType: string | null) => new Discord.Collection([['a1', { contentType }]])

		it.each([
			['an image', { attachments: attachment('image/png') }],
			['a video', { attachments: attachment('video/mp4') }],
			['a GIF embed', { embeds: [{ data: { type: 'gifv' } }] }],
		])('creates a thread for a message with %s and no text', async (_, media) => {
			const { message, startThread } = fakeMessage({ content: '', ...media })
			await listener.onMessageCreate(message)
			expect(startThread).toHaveBeenCalledWith({ name: 'Ada · 2026-12-01', autoArchiveDuration: 60 })
		})

		it.each([
			['only text', {}],
			['a file', { attachments: attachment('application/pdf') }],
			['a link preview', { embeds: [{ data: { type: 'link' } }] }],
		])('ignores a message with %s', async (_, media) => {
			const { message, startThread } = fakeMessage(media)
			await listener.onMessageCreate(message)
			expect(startThread).not.toHaveBeenCalled()
		})
	})

	describe('with a thread delay', () => {
		beforeEach(async () => {
			vi.useFakeTimers()
			bot = testBot({ threadDelay: 3 })
			vi.spyOn(bot.logger, 'warn')
			listener = new MessageCreateListener(bot)
			await bot.services.require(Watchlist).add('g1', 'c1', { autoArchiveDuration: 60 })
		})

		afterEach(() => {
			vi.useRealTimers()
		})

		/** Post the message, then let the delay pass */
		async function post(message: Discord.Message) {
			const handled = listener.onMessageCreate(message)
			await vi.advanceTimersByTimeAsync(3000)
			await handled
		}

		it('opens the thread after the delay', async () => {
			const { message, startThread } = fakeMessage()
			const handled = listener.onMessageCreate(message)
			await vi.advanceTimersByTimeAsync(2999)
			expect(startThread).not.toHaveBeenCalled()
			await vi.advanceTimersByTimeAsync(1)
			await handled
			expect(startThread).toHaveBeenCalledOnce()
		})

		it('names the thread from the message as edited during the delay', async () => {
			const { message, startThread } = fakeMessage()
			const edited = { ...message, content: 'Fixed typo', startThread } as unknown as Discord.Message
			await post({ ...message, fetch: async () => edited } as unknown as Discord.Message)
			expect(startThread).toHaveBeenCalledWith({ name: 'Ada · Fixed typo', autoArchiveDuration: 60 })
		})

		it('does nothing for a message deleted during the delay', async () => {
			const { message, startThread } = fakeMessage({
				fetch: async () => {
					throw apiError(RESTJSONErrorCodes.UnknownMessage)
				},
			})
			await post(message)
			expect(startThread).not.toHaveBeenCalled()
			expect(bot.logger.warn).not.toHaveBeenCalled()
		})

		it('does nothing for a message that got a thread during the delay', async () => {
			const { message, startThread } = fakeMessage()
			await post({ ...message, fetch: async () => ({ ...message, hasThread: true }) } as unknown as Discord.Message)
			expect(startThread).not.toHaveBeenCalled()
		})

		it('does nothing when the channel is removed during the delay', async () => {
			const { message, startThread } = fakeMessage()
			const handled = listener.onMessageCreate(message)
			await bot.services.require(Watchlist).remove('g1', 'c1')
			await vi.advanceTimersByTimeAsync(3000)
			await handled
			expect(startThread).not.toHaveBeenCalled()
		})

		it('does not wait for messages in channels that are not watched', async () => {
			const { message } = fakeMessage({ channelId: 'other' })
			const timers = vi.getTimerCount()
			await listener.onMessageCreate(message)
			expect(message.fetch).not.toHaveBeenCalled()
			expect(vi.getTimerCount()).toBe(timers)
		})
	})

	it('warns once at startup when the Message Content intent is missing', () => {
		const botWithoutIntent = testBot({}, { intents: [] })
		vi.spyOn(botWithoutIntent.logger, 'warn')
		new MessageCreateListener(botWithoutIntent).onReady()
		expect(botWithoutIntent.logger.warn).toHaveBeenCalledTimes(1)

		listener.onReady()
		expect(bot.logger.warn).not.toHaveBeenCalled()
	})
})
