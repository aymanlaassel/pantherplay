// The contract between screens and the database. Mirrors the W3-04 tables, in camelCase.
import type { SkillLevel } from '@/components/badge-level';
import type { Campus } from '@/components/campus-toggle';

export type GameStatus = 'open' | 'confirmed' | 'full' | 'cancelled' | 'completed';
export type PlayerStatus = 'joined' | 'waitlisted' | 'left';
export type Duration = 60 | 90 | 120;
export type SportCode = 'basketball' | 'soccer' | 'volleyball' | 'tennis' | 'pickleball' | 'flag_football';

// A row of the sports table: the code is stored on a game, the name is what screens show.
export type Sport = { code: SportCode; name: string };
export type JoinResult = 'joined' | 'waitlisted';

// A row of profile_sports: one sport the signed-in user plays, and their level in it.
export type MySport = { sport: SportCode; level: SkillLevel };

export type Profile = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  campus: Campus | null;
};

export type Location = {
  id: string;
  campus: Campus;
  name: string;
  photoUrl: string | null;
  latitude: number;
  longitude: number;
};

export type Player = {
  profile: Profile;
  status: PlayerStatus;
  joinedAt: string;
};

// What is stored for a game.
export type GameRecord = {
  id: string;
  host: Profile;
  sport: Sport;
  location: Location;
  startsAt: string; // ISO time
  durationMinutes: Duration;
  skillLevel: SkillLevel;
  maxPlayers: number;
  notes: string | null;
  status: GameStatus;
  players: Player[];
};

// What screens get: the record plus values counted from the data, never stored.
export type Game = GameRecord & {
  spotsFilled: number; // players with status joined
  hostGamesCount: number; // games the host has posted, not counting cancelled ones
  isHost: boolean; // the signed-in user hosts this game
  myStatus: 'joined' | 'waitlisted' | null; // the signed-in user's place in this game
  waitlistPosition: number | null; // 1 for first in line, when myStatus is waitlisted
};

// The campus comes from the location, so it is not sent.
export type NewGame = {
  sport: SportCode;
  locationId: string;
  startsAt: string;
  durationMinutes: Duration;
  maxPlayers: number;
  skillLevel: SkillLevel;
  notes: string;
};

// Who can start a direct chat with me (profiles.dm_privacy): accepted friends only, or everyone.
export type DmPrivacy = 'friends' | 'everyone';
