// Opens the phone's share sheet with a game's sport, time and spot, plus a link that opens it in the app.
import { Alert, Share } from 'react-native';

import type { Game } from '@/api/types';
import { endsAt, formatTimeRange } from '@/lib/format-time';

export function shareMessage(game: Game): string {
  // An absolute date, not "Today": the message may be read on another day.
  const day = new Date(game.startsAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const time = `${day}, ${formatTimeRange(game.startsAt, endsAt(game.startsAt, game.durationMinutes))}`;
  const spot = `${game.location.name} - ${game.location.campus}`;
  const cancelled = game.status === 'cancelled' ? ' (cancelled)' : '';
  return `${game.sport.name} on PantherPlay${cancelled}\n${time}\n${spot}\npantherplay://game/${game.id}`;
}

// Never throws to the screen: if the share sheet can't open, the player is told. Closing the sheet is not an error.
export async function shareGame(game: Game): Promise<void> {
  try {
    await Share.share({ message: shareMessage(game) });
  } catch {
    Alert.alert("Couldn't open sharing", 'Please try again.');
  }
}
