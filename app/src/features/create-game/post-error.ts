// What Create game and Edit game say when saving fails. The database's own message is shown when it tells
// the person what to do; anything else (offline, a server error) gets the generic retry text.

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

// update_game's own messages that tell the host why the edit can't go through (W8-35).
const EDIT_REFUSED = [/^Max players can't be below the \d+ players already joined$/, /^Game is cancelled$/, /^Game has already started$/, /^Only the host can edit this game$/];

export const SAVE_FAILED = "Couldn't save your changes. Try again.";

// What Edit game says when saving fails: the same spot messages as Create, plus update_game's own.
export function saveErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (EDIT_REFUSED.some((pattern) => pattern.test(message))) return `${message}.`;
  const posted = postErrorText(error);
  return posted === POST_FAILED ? SAVE_FAILED : posted;
}
