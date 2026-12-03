// Turns a loaded game back into Create game form values, so Edit game opens filled in.
import type { Game } from '@/api/types';
import { SKILL_LEVEL_LABEL } from '@/components/badge-level';

import type { GameForm } from './validate';

// Fills the form with a game's current details, for Edit game (W8-36).
export function toGameForm(game: Game): GameForm {
  return {
    sport: game.sport.code,
    startsAt: new Date(game.startsAt),
    durationMinutes: game.durationMinutes,
    campus: game.location.campus,
    location: game.location,
    players: game.maxPlayers,
    skill: SKILL_LEVEL_LABEL[game.skillLevel],
    notes: game.notes ?? '',
  };
}
