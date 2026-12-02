import type { Game } from '@/api/types';
import type { GameBadgeStatus } from '@/components/badge-status';

// 'open' has no badge; the rest match Badge/Status.
export type GameState = 'open' | GameBadgeStatus;

const SOON_MS = 15 * 60_000;
const ALMOST_FULL_SPOTS = 3;

// What the badge and the action button show for a game, worked out from its data.
// Ranked: cancelled, joined, full, starting soon, confirmed, almost full.
export function gameState(game: Game, now: Date = new Date()): GameState {
  if (game.status === 'cancelled') return 'cancelled';
  if (game.myStatus === 'joined') return 'joined';
  if (game.myStatus === 'waitlisted') return 'open'; // no waitlist badge: Felipe decided on Nov 25 to show the position only
  const spotsLeft = game.maxPlayers - game.spotsFilled;
  if (spotsLeft <= 0) return 'full';
  const untilStart = new Date(game.startsAt).getTime() - now.getTime();
  if (untilStart > 0 && untilStart <= SOON_MS) return 'starting-soon';
  if (game.status === 'confirmed') return 'confirmed';
  return spotsLeft <= ALMOST_FULL_SPOTS ? 'almost-full' : 'open';
}

// The host can edit until the game is cancelled or has started, the same rule update_game checks (W8-35).
export function canEditGame(game: Game, now: Date = new Date()): boolean {
  return game.isHost && game.status !== 'cancelled' && game.status !== 'completed' && new Date(game.startsAt) > now;
}
