// Groups a chat's messages into runs (W8-57, Felipe's chat mockup): back-to-back messages from the
// same person. In a game chat, the sender's name shows once above the first message of a run and
// their photo once beside the last one.
import type { Message } from '@/api/chat';

export type RunPosition = { first: boolean; last: boolean };

// `messages` oldest first, as the chat keeps them. Keyed by message id.
export function runPositions(messages: readonly Message[]): Map<string, RunPosition> {
  return new Map(messages.map((message, index) => [message.id, {
    first: messages[index - 1]?.senderId !== message.senderId,
    last: messages[index + 1]?.senderId !== message.senderId,
  }]));
}
