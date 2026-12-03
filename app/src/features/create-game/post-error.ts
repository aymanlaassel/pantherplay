// What Create game says when posting fails. The database's own message is shown when it's one
// the person can fix; anything else (offline, a server error) gets the generic retry text.

// create_game's message when the spot already has a game at that time (W8-33).
export const SPOT_BOOKED = 'That spot is already booked then';

// create_game's message when the spot isn't for the sport (W8-34). The spot list only shows spots
// for the chosen sport, so this is rare, but the database has the final say.
export const WRONG_SPORT = "That spot isn't for that sport";

export const POST_FAILED = "Couldn't post your game. Try again.";

export function postErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message === SPOT_BOOKED) return `${SPOT_BOOKED}. Pick another time or place.`;
  if (message === WRONG_SPORT) return `${WRONG_SPORT}. Pick another place.`;
  return POST_FAILED;
}
