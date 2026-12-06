import { AbstractEventSubscriber, type Discord, type SubscribedEventsType } from 'discord-mel'

import { Watchlist } from '../services/watchlist.js'

/** Forgets guilds the bot was removed from and channels that were deleted */
export default class CleanupListener extends AbstractEventSubscriber {
	public getSubscribedEvents(): SubscribedEventsType {
		return {
			guildDelete: ['onGuildDelete'],
			channelDelete: ['onChannelDelete'],
		}
	}

	public async onGuildDelete(guild: Discord.Guild): Promise<void> {
		// discord.js emits guildDelete only when the bot leaves the guild, not during outages
		if (await this.mel.services.require(Watchlist).removeGuild(guild.id)) {
			this.mel.logger.info(`Removed from guild ${guild.id}, its state was deleted`, 'AutoThread')
		}
	}

	public async onChannelDelete(channel: Discord.DMChannel | Discord.NonThreadGuildBasedChannel): Promise<void> {
		if (channel.isDMBased()) return
		if (await this.mel.services.require(Watchlist).remove(channel.guildId, channel.id)) {
			this.mel.logger.info(`Channel ${channel.id} of guild ${channel.guildId} was deleted and is no longer watched`, 'AutoThread')
		}
	}
}
