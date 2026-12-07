import { AbstractEventSubscriber, Discord, type SubscribedEventsType } from 'discord-mel'

import { missingPermissions } from '../services/permissions.js'
import { renderThreadName } from '../services/threadName.js'
import { Watchlist } from '../services/watchlist.js'

const { GatewayIntentBits, RESTJSONErrorCodes } = Discord

/** Seconds between a message and its thread, unless the config sets threadDelay */
const DEFAULT_THREAD_DELAY = 3

/** Opens a thread under every new message posted in a watched channel */
export default class MessageCreateListener extends AbstractEventSubscriber {
	public getSubscribedEvents(): SubscribedEventsType {
		return {
			ready: ['onReady'],
			messageCreate: ['onMessageCreate'],
		}
	}

	public onReady(): void {
		// Message Content is privileged: discord-mel drops it at login if the application lacks it
		if (!this.mel.client.options.intents.has(GatewayIntentBits.MessageContent)) {
			this.mel.logger.warn(
				'Message Content intent is not enabled: thread names will use the "{author} · {date}" fallback, ' +
					'and media-only channels get no threads.',
				'AutoThread',
			)
		}
	}

	public async onMessageCreate(message: Discord.Message): Promise<void> {
		if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return
		if (!this.mel.services.require(Watchlist).get(message.guildId, message.channelId)) return

		// Wait a moment, so the thread does not pop up under the message as it is sent. The message is
		// then fetched again: it may have been deleted or edited, got a thread, or got its link embeds.
		const delay = this.mel.config.threadDelay ?? DEFAULT_THREAD_DELAY
		if (delay > 0) {
			await new Promise(resolve => setTimeout(resolve, delay * 1000))
			try {
				message = await message.fetch()
			} catch (error) {
				if (error instanceof Discord.DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage) return
				this.mel.logger.warn(`Failed to fetch message ${message.id} again`, 'AutoThread', toError(error))
				return
			}
		}

		await this.openThread(message)
	}

	private async openThread(message: Discord.Message): Promise<void> {
		if (!message.inGuild()) return
		// Read again after the delay: the channel may no longer be watched, or its options changed
		const options = this.mel.services.require(Watchlist).get(message.guildId, message.channelId)
		if (!options || message.hasThread) return
		if (options.ignoreRoles.length > 0 && message.member?.roles.cache.hasAny(...options.ignoreRoles)) return
		if (options.mediaOnly && !hasMedia(message)) return

		const where = `guild ${message.guildId}, channel ${message.channelId}`
		const me = message.guild.members.me
		const permissions = me ? message.channel.permissionsFor(me) : null
		const missing = missingPermissions(permissions, false)
		if (missing.length > 0) {
			this.mel.logger.warn(`Missing permissions in ${where}: ${missing.join(', ')}`, 'AutoThread')
			return
		}

		const name = renderThreadName(options.nameTemplate, {
			author: message.member?.displayName ?? message.author.displayName,
			content: message.content,
			date: message.createdAt,
			channel: 'name' in message.channel ? message.channel.name : '',
		})

		// discord.js from here: discord-mel has no abstraction for threads,
		// so the thread is created (and greeted) with discord.js's own API.
		let thread: Discord.AnyThreadChannel
		try {
			// Without a duration, discord.js uses the channel's "Hide After Inactivity" setting
			thread = await message.startThread({ name, autoArchiveDuration: options.autoArchiveDuration ?? undefined })
		} catch (error) {
			if (error instanceof Discord.DiscordAPIError) {
				// Someone else (a user or another bot) created a thread at the same moment
				if (error.code === RESTJSONErrorCodes.ThreadAlreadyCreatedForMessage) return

				if (error.code === RESTJSONErrorCodes.MissingPermissions || error.code === RESTJSONErrorCodes.MissingAccess) {
					this.mel.logger.warn(`Missing permissions in ${where}: ${error.message}`, 'AutoThread')
					return
				}
			}
			this.mel.logger.error(`Failed to create a thread in ${where}`, 'AutoThread', toError(error))
			return
		}

		if (!options.greeting) return
		if (missingPermissions(permissions, true).length > 0) {
			this.mel.logger.warn(`Missing permissions to greet in ${where}: SendMessagesInThreads`, 'AutoThread')
			return
		}
		await thread.send({ content: options.greeting, allowedMentions: { parse: [] } }).catch(error => {
			this.mel.logger.warn(`Failed to post the greeting in thread ${thread.id} (${where})`, 'AutoThread', toError(error))
		})
	}
}

/**
 * Whether a message has an image or a video: an attachment, or an embed already resolved when it is posted.
 * Like the text, attachments and embeds are only sent to bots with the Message Content intent.
 */
function hasMedia(message: Discord.Message): boolean {
	return (
		message.attachments.some(attachment => /^(image|video)\//.test(attachment.contentType ?? '')) ||
		message.embeds.some(embed => embed.data.type === 'image' || embed.data.type === 'video' || embed.data.type === 'gifv')
	)
}

function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error))
}
