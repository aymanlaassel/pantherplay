// Discover's search box and day chips (W8-41). They narrow the list on the phone, after the
// filter modal's sport, time and level (applyFilters in ./filters.ts); there's no server-side search.
import type { Game } from '@/api/types';

// How many day chips there are: today and the next 6 days.
export const DAYS = 7;

// The start (midnight, device timezone) of the day `offset` days from `now`: 0 is today.
export function dayStart(offset: number, now: Date = new Date()): Date {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);  // setDate handles month ends and daylight saving
  return date;
}

// True if the game starts on that day, in the device timezone (times are shown that way too).
export function startsOnDay(game: Game, offset: number, now: Date = new Date()): boolean {
  const start = new Date(game.startsAt);
  return start >= dayStart(offset, now) && start < dayStart(offset + 1, now);
}

// True if the text is in the game's sport, spot or host name, ignoring case. Empty text matches all.
export function matchesSearch(game: Game, text: string): boolean {
  const query = text.trim().toLocaleLowerCase();
  if (!query) return true;
  return [game.sport.name, game.location.name, game.host.fullName].some((field) =>
    field.toLocaleLowerCase().includes(query),
  );
}

export function applySearchAndDay(games: Game[], search: string, day: number, now: Date = new Date()): Game[] {
  return games.filter((game) => startsOnDay(game, day, now) && matchesSearch(game, search));
}
