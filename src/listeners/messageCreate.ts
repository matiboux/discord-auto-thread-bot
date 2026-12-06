import { AbstractEventSubscriber, Discord, type SubscribedEventsType } from 'discord-mel'

import { missingPermissions } from '../services/permissions.js'
import { renderThreadName } from '../services/threadName.js'
import { Watchlist } from '../services/watchlist.js'

const { GatewayIntentBits, RESTJSONErrorCodes } = Discord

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
				'Message Content intent is not enabled: thread names will use the "{author} — {date}" fallback.',
				'AutoThread',
			)
		}
	}

	public async onMessageCreate(message: Discord.Message): Promise<void> {
		if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return

		const options = this.mel.services.require(Watchlist).get(message.guildId, message.channelId)
		if (!options || message.hasThread) return
		if (options.ignoreRoles.length > 0 && message.member?.roles.cache.hasAny(...options.ignoreRoles)) return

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
			thread = await message.startThread({ name, autoArchiveDuration: options.autoArchiveDuration })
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

function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error))
}
