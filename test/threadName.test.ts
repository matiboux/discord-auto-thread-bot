import { describe, expect, it } from 'vitest'

import {
	cleanContent,
	DEFAULT_TEMPLATE,
	MAX_THREAD_NAME_LENGTH,
	renderThreadName,
	type ThreadNameFields,
} from '../src/services/threadName.js'

const fields = (overrides: Partial<ThreadNameFields> = {}): ThreadNameFields => ({
	author: 'Ada',
	content: 'Hello world',
	date: new Date('2026-12-01T10:00:00Z'),
	channel: 'general',
	...overrides,
})

describe('renderThreadName', () => {
	it('renders the default template', () => {
		expect(renderThreadName(DEFAULT_TEMPLATE, fields())).toBe('Ada · Hello world')
	})

	it('replaces every placeholder', () => {
		expect(renderThreadName('{channel}/{date}/{author}: {content}', fields())).toBe(
			'general/2026-12-01/Ada: Hello world',
		)
	})

	it('leaves unknown placeholders as is', () => {
		expect(renderThreadName('{author} {unknown}', fields())).toBe('Ada {unknown}')
	})

	it('falls back to author and date when the content is empty', () => {
		expect(renderThreadName(DEFAULT_TEMPLATE, fields({ content: '' }))).toBe('Ada · 2026-12-01')
		expect(renderThreadName('Q: {content}', fields({ content: '<@123>' }))).toBe('Ada · 2026-12-01')
	})

	it('uses the default template when the template renders to an empty string', () => {
		expect(renderThreadName('', fields())).toBe('Ada · Hello world')
		expect(renderThreadName('   ', fields())).toBe('Ada · Hello world')
		expect(renderThreadName('{channel}', fields({ channel: '' }))).toBe('Ada · Hello world')
	})

	it('truncates to 100 characters with an ellipsis', () => {
		const name = renderThreadName(DEFAULT_TEMPLATE, fields({ content: 'a'.repeat(200) }))
		expect(name).toHaveLength(MAX_THREAD_NAME_LENGTH)
		expect(name.endsWith('a…')).toBe(true)
	})

	it('keeps names of exactly 100 characters untouched', () => {
		const content = 'b'.repeat(MAX_THREAD_NAME_LENGTH - 'Ada · '.length)
		expect(renderThreadName(DEFAULT_TEMPLATE, fields({ content }))).toBe(`Ada · ${content}`)
	})

	it('does not split characters made of two code units when truncating', () => {
		const name = renderThreadName('{content}', fields({ content: '😀'.repeat(60) }))
		expect(name.length).toBeLessThanOrEqual(MAX_THREAD_NAME_LENGTH)
		expect(name).toBe(`${'😀'.repeat(49)}…`)
	})
})

describe('cleanContent', () => {
	it('keeps only the first line', () => {
		expect(cleanContent('First line\nSecond line')).toBe('First line')
		expect(cleanContent('\n\n  First line  \nSecond')).toBe('First line')
	})

	it('strips user, role, channel, command and everyone mentions', () => {
		expect(cleanContent('<@123> <@!456> hi <@&789> in <#42> </ping:99> @everyone @here')).toBe('hi in')
	})

	it('strips inline markdown', () => {
		expect(cleanContent('**bold** __under__ ~~strike~~ ||spoiler|| `code` *it* _it_')).toBe(
			'bold under strike spoiler code it it',
		)
	})

	it('keeps underscores and asterisks inside words', () => {
		expect(cleanContent('use snake_case_names and 2*3*4')).toBe('use snake_case_names and 2*3*4')
	})

	it('strips line prefixes', () => {
		expect(cleanContent('# Title')).toBe('Title')
		expect(cleanContent('-# small')).toBe('small')
		expect(cleanContent('> quoted')).toBe('quoted')
		expect(cleanContent('- item')).toBe('item')
		expect(cleanContent('1. first')).toBe('first')
	})

	it('keeps link text, emoji names and escaped characters', () => {
		expect(cleanContent('[docs](https://example.com) <https://a.b> <:wave:123> \\*literal\\*')).toBe(
			'docs https://a.b :wave: *literal*',
		)
	})

	it('returns an empty string for mention-only or empty content', () => {
		expect(cleanContent('')).toBe('')
		expect(cleanContent('<@1> <t:1700000000:R>')).toBe('')
	})
})
