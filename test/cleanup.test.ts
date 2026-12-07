import type { Discord, Mel } from 'discord-mel'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import CleanupListener from '../src/listeners/cleanup.js'
import { Watchlist } from '../src/services/watchlist.js'
import { testBot } from './helpers.js'

describe('CleanupListener', () => {
	let bot: Mel
	let listener: CleanupListener

	beforeEach(async () => {
		bot = testBot()
		vi.spyOn(bot.logger, 'info')
		listener = new CleanupListener(bot)
		await bot.services.require(Watchlist).add('g1', 'c1')
		await bot.services.require(Watchlist).add('g1', 'c2')
		await bot.services.require(Watchlist).add('g2', 'c3')
	})

	it('deletes the state of a guild the bot was removed from', async () => {
		await listener.onGuildDelete({ id: 'g1' } as Discord.Guild)
		expect(bot.services.require(Watchlist).list('g1')).toEqual([])
		expect(bot.services.require(Watchlist).list('g2')).toHaveLength(1)
	})

	it('stops watching a deleted channel', async () => {
		await listener.onChannelDelete({ id: 'c1', guildId: 'g1', isDMBased: () => false } as Discord.TextChannel)
		expect(bot.services.require(Watchlist).list('g1').map(([channelId]) => channelId)).toEqual(['c2'])
	})

	it('ignores deleted channels that were not watched', async () => {
		await listener.onChannelDelete({ id: 'c9', guildId: 'g1', isDMBased: () => false } as Discord.TextChannel)
		expect(bot.services.require(Watchlist).list('g1')).toHaveLength(2)
		expect(bot.logger.info).not.toHaveBeenCalled()
	})
})
