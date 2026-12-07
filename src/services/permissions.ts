import { Discord } from 'discord-mel'

const { PermissionFlagsBits } = Discord

/** Channel permissions the bot needs to open a thread on a message */
export const THREAD_PERMISSIONS = [
	PermissionFlagsBits.ViewChannel,
	PermissionFlagsBits.ReadMessageHistory,
	PermissionFlagsBits.CreatePublicThreads,
]

/** Channel permissions the bot also needs to post the greeting in the thread */
export const GREETING_PERMISSIONS = [PermissionFlagsBits.SendMessagesInThreads]

/** Names of the permissions missing for the bot in a channel (all of them if unknown) */
export function missingPermissions(
	permissions: Readonly<Discord.PermissionsBitField> | null | undefined,
	withGreeting: boolean,
): Discord.PermissionsString[] {
	const required = withGreeting ? [...THREAD_PERMISSIONS, ...GREETING_PERMISSIONS] : THREAD_PERMISSIONS
	return (permissions ?? new Discord.PermissionsBitField()).missing(required)
}
