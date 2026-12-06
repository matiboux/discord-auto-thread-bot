import type { Discord } from 'discord-mel'
import { beforeEach, describe, expect, it } from 'vitest'

import CleanupListener from '../src/listeners/cleanup.js'
import { watchlistOf } from '../src/services/watchlist.js'
import { fakeBot } from './helpers.js'

describe('CleanupListener', () => {
	let bot: ReturnType<typeof fakeBot>
	let listener: CleanupListener

	beforeEach(async () => {
		bot = fakeBot()
		listener = new CleanupListener(bot)
		await watchlistOf(bot).add('g1', 'c1')
		await watchlistOf(bot).add('g1', 'c2')
		await watchlistOf(bot).add('g2', 'c3')
	})

	it('deletes the state of a guild the bot was removed from', async () => {
		await listener.onGuildDelete({ id: 'g1' } as Discord.Guild)
		expect(watchlistOf(bot).list('g1')).toEqual([])
		expect(watchlistOf(bot).list('g2')).toHaveLength(1)
	})

	it('stops watching a deleted channel', async () => {
		await listener.onChannelDelete({ id: 'c1', guildId: 'g1', isDMBased: () => false } as Discord.TextChannel)
		expect(watchlistOf(bot).list('g1').map(([channelId]) => channelId)).toEqual(['c2'])
	})

	it('ignores deleted channels that were not watched', async () => {
		await listener.onChannelDelete({ id: 'c9', guildId: 'g1', isDMBased: () => false } as Discord.TextChannel)
		expect(watchlistOf(bot).list('g1')).toHaveLength(2)
		expect(bot.logger.info).not.toHaveBeenCalled()
	})
})
