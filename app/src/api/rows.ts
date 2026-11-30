// What Supabase sends back (snake_case rows) and how each row becomes a contract type.
// The only place that knows the database's column names.
import type { SkillLevel } from '@/components/badge-level';
import type { Campus } from '@/components/campus-toggle';

import type { Duration, GameRecord, GameStatus, Location, PlayerStatus, Profile, SportCode } from './types';

export type ProfileRow = { id: string; display_name: string; avatar_url: string | null; campus: Campus | null };
export type LocationRow = { id: string; campus: Campus; name: string; photo_url: string | null; latitude: number; longitude: number };

export type GameRow = {
  id: string;
  starts_at: string;
  duration_minutes: Duration;
  skill_level: SkillLevel;
  max_players: number;
  notes: string | null;
  status: GameStatus;
  // host and a player's profile come back null when the database hides them: someone you blocked
  // or who blocked you, or (host only) a host who deleted their account.
  host_id: string | null;
  host: ProfileRow | null;
  sport: { code: SportCode; name: string };
  location: LocationRow;
  players: { user_id: string; status: PlayerStatus; joined_at: string; profile: ProfileRow | null }[];
};

export const PROFILE_COLUMNS = 'id, display_name, avatar_url, campus';
export const LOCATION_COLUMNS = 'id, campus, name, photo_url, latitude, longitude';

// One request for a game and everything its card and page show. `!host_id` / `!user_id` say which
// link to profiles to follow; `!inner` lets getGames filter games by their location's campus.
export const GAME_COLUMNS = `
  id, starts_at, duration_minutes, skill_level, max_players, notes, status, host_id,
  host:profiles!host_id (${PROFILE_COLUMNS}),
  sport:sports (code, name),
  location:locations!inner (${LOCATION_COLUMNS}),
  players:game_players (user_id, status, joined_at, profile:profiles!user_id (${PROFILE_COLUMNS}))
`;

export function toProfile(row: ProfileRow): Profile {
  return { id: row.id, fullName: row.display_name, avatarUrl: row.avatar_url, campus: row.campus };
}

// What screens show for a profile the database hid (see GameRow). Tapping it opens the player
// page, which says "not found", so a blocked person can't tell they were blocked.
export const HIDDEN_PLAYER_NAME = 'Hidden player';
export function hiddenProfile(id: string): Profile {
  return { id, fullName: HIDDEN_PLAYER_NAME, avatarUrl: null, campus: null };
}

// A profile from a join that may have been hidden: the profile, or "Hidden player" with the id we do know.
export function toProfileOrHidden(row: ProfileRow | null, id: string | null): Profile {
  return row ? toProfile(row) : hiddenProfile(id ?? '');
}

export function toLocation(row: LocationRow): Location {
  return { id: row.id, campus: row.campus, name: row.name, photoUrl: row.photo_url, latitude: row.latitude, longitude: row.longitude };
}

export function toGameRecord(row: GameRow): GameRecord {
  return {
    id: row.id,
    host: toProfileOrHidden(row.host, row.host_id),
    sport: row.sport,
    location: toLocation(row.location),
    startsAt: row.starts_at,
    durationMinutes: row.duration_minutes,
    skillLevel: row.skill_level,
    maxPlayers: row.max_players,
    notes: row.notes,
    status: row.status,
    players: row.players.map((p) => ({ profile: toProfileOrHidden(p.profile, p.user_id), status: p.status, joinedAt: p.joined_at })),
  };
}
