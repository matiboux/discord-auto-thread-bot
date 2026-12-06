import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { AbstractDB, AbstractState, type IBaseDB } from 'discord-mel'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_CHANNEL_OPTIONS, Watchlist } from '../src/services/watchlist.js'

/** discord-mel's state, persisted to a file like in the bot */
class FileState extends AbstractState<IBaseDB> {
	protected initProperties(): void {
		this._db = new AbstractDB()
	}
}

describe('Watchlist', () => {
	let dir: string
	let stateFile: string
	let watchlist: Watchlist

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchlist-'))
		stateFile = path.join(dir, 'data', 'state.json')
		watchlist = new Watchlist(new FileState(stateFile))
	})

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true })
	})

	it('adds a channel with the default options', async () => {
		await watchlist.add('g1', 'c1')
		expect(watchlist.get('g1', 'c1')).toEqual(DEFAULT_CHANNEL_OPTIONS)
		expect(watchlist.get('g1', 'other')).toBeUndefined()
		expect(watchlist.get('other', 'c1')).toBeUndefined()
	})

	it('uses the configured defaults', async () => {
		watchlist = new Watchlist(new FileState(stateFile), { greeting: 'Hi!', autoArchiveDuration: 60 })
		expect(await watchlist.add('g1', 'c1')).toMatchObject({ greeting: 'Hi!', autoArchiveDuration: 60 })
	})

	it('updates only the given options of a watched channel', async () => {
		await watchlist.add('g1', 'c1', { greeting: 'Welcome', ignoreRoles: ['r1'] })
		const options = await watchlist.add('g1', 'c1', { autoArchiveDuration: 10080 })
		expect(options).toEqual({ ...DEFAULT_CHANNEL_OPTIONS, greeting: 'Welcome', ignoreRoles: ['r1'], autoArchiveDuration: 10080 })
	})

	it('can clear the greeting', async () => {
		await watchlist.add('g1', 'c1', { greeting: 'Welcome' })
		expect((await watchlist.add('g1', 'c1', { greeting: null })).greeting).toBeNull()
	})

	it('ignores invalid options', async () => {
		const options = await watchlist.add('g1', 'c1', {
			nameTemplate: '  ',
			autoArchiveDuration: 42 as never,
			greeting: '',
		})
		expect(options).toEqual(DEFAULT_CHANNEL_OPTIONS)
	})

	it('lists the channels of a guild', async () => {
		await watchlist.add('g1', 'c1')
		await watchlist.add('g1', 'c2')
		await watchlist.add('g2', 'c3')
		expect(watchlist.list('g1').map(([channelId]) => channelId)).toEqual(['c1', 'c2'])
		expect(watchlist.list('unknown')).toEqual([])
	})

	it('removes a channel', async () => {
		await watchlist.add('g1', 'c1')
		expect(await watchlist.remove('g1', 'c1')).toBe(true)
		expect(await watchlist.remove('g1', 'c1')).toBe(false)
		expect(watchlist.list('g1')).toEqual([])
	})

	it('removes a guild', async () => {
		await watchlist.add('g1', 'c1')
		expect(await watchlist.removeGuild('g1')).toBe(true)
		expect(await watchlist.removeGuild('g1')).toBe(false)
		expect(watchlist.get('g1', 'c1')).toBeUndefined()
	})

	it('seeds only guilds that are not in the state yet', async () => {
		await watchlist.add('g1', 'c1')
		const added = await watchlist.seed({ g1: ['c2'], g2: ['c3', 'c4'] })
		expect(added).toBe(2)
		expect(watchlist.get('g1', 'c2')).toBeUndefined()
		expect(watchlist.list('g2').map(([channelId]) => channelId)).toEqual(['c3', 'c4'])
	})

	it('persists changes across restarts', async () => {
		await watchlist.add('g1', 'c1', { greeting: null, ignoreRoles: ['r1', 'r2'] })
		await watchlist.add('g1', 'c2')
		await watchlist.remove('g1', 'c2')

		const restarted = new Watchlist(new FileState(stateFile))
		expect(restarted.list('g1')).toEqual([['c1', { ...DEFAULT_CHANNEL_OPTIONS, ignoreRoles: ['r1', 'r2'] }]])
	})
})
