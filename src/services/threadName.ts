export const DEFAULT_TEMPLATE = '{author} — {content}'
export const FALLBACK_TEMPLATE = '{author} — {date}'

/** Discord's limit for channel and thread names */
export const MAX_THREAD_NAME_LENGTH = 100

export interface ThreadNameFields {
	author: string
	/** Raw message content, cleaned up before rendering */
	content: string
	date: Date
	channel: string
}

// Private use character, cannot be typed in a message
const ESCAPE = '\uE000'
const ESCAPED_PATTERN = new RegExp(`${ESCAPE}(\\d+)${ESCAPE}`, 'g')

/** First line of a message, with markdown, mentions and extra whitespace removed */
export function cleanContent(raw: string): string {
	const firstLine = raw.trim().split('\n', 1)[0] ?? ''

	// Set escaped characters aside so that they are not taken for markdown
	const escaped: string[] = []
	const protect = (_: string, char: string) => `${ESCAPE}${escaped.push(char) - 1}${ESCAPE}`
	const restore = (_: string, index: string) => escaped[Number(index)] ?? ''

	return (
		firstLine
			.replace(/\\([^\w\s])/g, protect)
			// Mentions: users, roles, channels, slash commands, @everyone and @here
			.replace(/<(?:@[!&]?|#)\d+>|<\/[^:>]+:\d+>|@(?:everyone|here)\b/g, '')
			// Timestamps <t:1700000000:R>
			.replace(/<t:\d+(?::[a-zA-Z])?>/g, '')
			// Custom emojis <:name:id> become :name:
			.replace(/<a?(:\w+:)\d+>/g, '$1')
			// Masked links [text](url) keep their text, bare <url> lose their brackets
			.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
			.replace(/<(https?:[^>\s]+)>/g, '$1')
			// Line prefixes: headings, subtext, quotes, list items
			.replace(/^(?:#{1,3}|-#|>{1,3}|[-*+]|\d+\.)\s+/, '')
			// Inline formatting: code, bold, underline, strikethrough, spoilers
			.replace(/`+|\*\*|__|~~|\|\|/g, '')
			// Single-character emphasis *text* and _text_
			.replace(/(^|[^\w*])[*_](?=\S)(.+?)(?<=\S)[*_](?![\w*])/g, '$1$2')
			// Escaped characters are kept, without their backslash
			.replace(ESCAPED_PATTERN, restore)
			.replace(/\s+/g, ' ')
			.trim()
	)
}

function render(template: string, values: Record<string, string>): string {
	return template
		.replace(/\{(author|content|date|channel)\}/g, (_, key: string) => values[key] ?? '')
		.replace(/\s+/g, ' ')
		.trim()
}

/** Cut to the name length limit, without splitting a character, ending with an ellipsis */
function truncate(name: string): string {
	if (name.length <= MAX_THREAD_NAME_LENGTH) {
		return name
	}

	let result = ''
	for (const char of name) {
		if (result.length + char.length > MAX_THREAD_NAME_LENGTH - 1) break
		result += char
	}
	return `${result.trimEnd()}…`
}

/**
 * Render a thread name from a template with the placeholders
 * {author}, {content}, {date} and {channel}.
 * Always returns a non-empty name of at most 100 characters.
 */
export function renderThreadName(template: string, fields: ThreadNameFields): string {
	const values = {
		author: fields.author.trim(),
		content: cleanContent(fields.content),
		date: fields.date.toISOString().slice(0, 10),
		channel: fields.channel.trim(),
	}

	const withFallback = (tpl: string) =>
		// Messages without text (e.g. only an attachment) are named after their author and date
		tpl.includes('{content}') && !values.content ? FALLBACK_TEMPLATE : tpl

	const name =
		render(withFallback(template), values) ||
		// A template rendering to nothing falls back to the default one
		render(withFallback(DEFAULT_TEMPLATE), values) ||
		values.date

	return truncate(name)
}
