// A stand-in for src/api/games.ts that works on the mock games, for screen tests that aren't
// about the database. In a test: jest.mock('@/api/games', () => require('@/mock/games-api'));
import { delay } from '@/api/delay';
import { SPORTS } from '@/api/sports';
import type { GameChanges } from '@/api/games';
import type { Game, GameRecord, JoinResult, NewGame } from '@/api/types';
import type { Campus } from '@/components/campus-toggle';
import { myPlace } from '@/api/my-place';
import { endsAt } from '@/lib/format-time';

import { mockGames } from './games';
import { LOCATIONS } from './locations';
import { ME } from './people';

let created = 0;

// Plays the part of Realtime: every write tells whoever is listening. Tests call notifyMockChange()
// to act as another phone changing the data.
const listeners = new Set<() => void>();
export const notifyMockChange = () => listeners.forEach((listener) => listener());

function listen(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export const onGamesChange = listen;
export const onGamePlayersChange = (_gameId: string, onChange: () => void) => listen(onChange);

function withCounts(record: GameRecord): Game {
  return {
    ...record,
    spotsFilled: record.players.filter((p) => p.status === 'joined').length,
    hostGamesCount: mockGames().filter((g) => g.host.id === record.host.id && g.status !== 'cancelled').length,
    ...myPlace(record, ME.id),
  };
}

function find(id: string): GameRecord {
  const record = mockGames().find((g) => g.id === id);
  if (!record) throw new Error('Game not found');
  return record;
}

// Midnight at the start of today, on this computer's clock.
function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

// Like the real getGames, games that have ended are left out. Mock games are at fixed times today, so
// `now` defaults to the start of today: otherwise screen tests would lose them later in the day. A test
// that passes its own `now` gets the real filter.
export async function getGames(campus: Campus, now: Date = startOfToday()): Promise<Game[]> {
  await delay();
  return mockGames()
    .filter((g) => g.location.campus === campus && g.status !== 'cancelled' && g.status !== 'completed')
    .filter((g) => new Date(endsAt(g.startsAt, g.durationMinutes)) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(withCounts);
}

export async function getGame(id: string): Promise<Game | null> {
  await delay();
  const record = mockGames().find((g) => g.id === id);
  return record ? withCounts(record) : null;
}

// Plays the part of join_game: joined if there is room, waitlisted if full.
export async function joinGame(id: string): Promise<JoinResult> {
  await delay();
  const record = find(id);
  if (record.status === 'cancelled') throw new Error('Game is cancelled');
  const mine = record.players.find((p) => p.profile.id === ME.id);
  if (mine?.status === 'joined' || mine?.status === 'waitlisted') return mine.status;
  const status: JoinResult = withCounts(record).spotsFilled >= record.maxPlayers ? 'waitlisted' : 'joined';
  if (mine) Object.assign(mine, { status, joinedAt: new Date().toISOString() });
  else record.players.push({ profile: ME, status, joinedAt: new Date().toISOString() });
  notifyMockChange();
  return status;
}

// Plays the part of leave_game: the host can't leave, they cancel instead.
export async function leaveGame(id: string): Promise<void> {
  await delay();
  const record = find(id);
  if (record.host.id === ME.id) throw new Error("The host can't leave their own game. Cancel it instead.");
  const mine = record.players.find((p) => p.profile.id === ME.id);
  if (mine) mine.status = 'left';
  notifyMockChange();
}

// Plays the part of cancel_game: only the host may cancel.
export async function cancelGame(id: string): Promise<void> {
  await delay();
  const record = find(id);
  if (record.host.id !== ME.id) throw new Error('Only the host can cancel this game');
  record.status = 'cancelled';
  notifyMockChange();
}

export async function createGame(input: NewGame): Promise<string> {
  await delay();
  const location = LOCATIONS.find((l) => l.id === input.locationId);
  const sport = SPORTS.find((s) => s.code === input.sport);
  if (!location || !sport) throw new Error('Unknown location or sport');
  created += 1;
  const { locationId, ...rest } = input;
  const id = `new-${created}`;
  mockGames().push({
    ...rest,
    id,
    host: ME,
    sport,
    location,
    notes: rest.notes.trim() || null,
    status: 'open',
    players: [{ profile: ME, status: 'joined', joinedAt: new Date().toISOString() }],
  });
  notifyMockChange();
  return id;
}

// Plays the part of update_game: host only, not cancelled, and not below the players already joined.
// No started check: mock games are at fixed times today, so screen tests would lose them at night.
export async function updateGame(id: string, changes: GameChanges): Promise<void> {
  await delay();
  const record = find(id);
  if (record.host.id !== ME.id) throw new Error('Only the host can edit this game');
  if (record.status === 'cancelled') throw new Error('Game is cancelled');
  const joined = withCounts(record).spotsFilled;
  if (changes.maxPlayers < joined) throw new Error(`Max players can't be below the ${joined} players already joined`);
  const location = LOCATIONS.find((l) => l.id === changes.locationId);
  if (!location) throw new Error('Unknown location');
  const { locationId, ...rest } = changes;
  Object.assign(record, { ...rest, location, notes: rest.notes.trim() || null });
  notifyMockChange();
}
