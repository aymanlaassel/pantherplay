import { router } from 'expo-router';
import { useState } from 'react';

import { createGame } from '@/api/games';

import { CAMPUSES, DURATIONS, MIN_PLAYERS, SKILLS } from './options';
import { postErrorText } from './post-error';
import { summarize } from './summarize';
import { toNewGame } from './to-new-game';
import { validateGame, type GameErrors, type GameForm } from './validate';

function nextHour(): Date {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return date;
}

const blankForm = (): GameForm => ({
  sport: null,
  startsAt: nextHour(),
  durationMinutes: DURATIONS[0].minutes,
  campus: CAMPUSES[0],
  location: null,
  players: MIN_PLAYERS,
  skill: SKILLS[0],
  notes: '',
});

const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);

const STATUS_NAME: Record<keyof GameErrors, string> = {
  sport: 'sport',
  startsAt: 'time',
  location: 'place',
  players: 'players',
  notes: 'notes',
};

// Empty-by-default fields stay quiet until the first Post press.
const QUIET: (keyof GameErrors)[] = ['sport', 'location'];

// What the button does with a valid form, and what to say if that fails. Edit game saves instead (W8-36).
export type GameFormSave = { save: (form: GameForm) => Promise<void>; errorText: (error: unknown) => string };

// Create game: posts the game and opens its page.
const postGame: GameFormSave = {
  save: async (form) => router.replace(`/game/${await createGame(toNewGame(form))}`),
  errorText: postErrorText,
};

export function useGameForm(initial: () => GameForm = blankForm, { save, errorText }: GameFormSave = postGame) {
  const [form, setForm] = useState(initial);
  const [start] = useState(form);
  const [attempted, setAttempted] = useState(false);
  const [posting, setPosting] = useState(false);
  // Why the last post failed, or null if it didn't.
  const [failure, setFailure] = useState<string | null>(null);

  const set = <K extends keyof GameForm>(key: K, value: GameForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const errors = validateGame(form);
  const keys = Object.keys(errors) as (keyof GameErrors)[];
  const shown: GameErrors = attempted ? errors : { ...errors, ...Object.fromEntries(QUIET.map((k) => [k, undefined])) };
  const missing = keys.map((key) => STATUS_NAME[key]);

  // Saves the form; says why it stopped if it did.
  const submit = async (): Promise<'invalid' | 'failed' | 'posted'> => {
    setAttempted(true);
    if (keys.length) return 'invalid';
    setPosting(true);
    setFailure(null);
    try {
      await save(form);
      return 'posted';
    } catch (error) {
      setFailure(errorText(error));
      return 'failed';
    } finally {
      setPosting(false);
    }
  };

  const summary = missing.length ? `Still needed: ${missing.join(', ')}` : summarize(form);
  const status = failure ?? summary;
  const isDirty = (Object.keys(form) as (keyof GameForm)[]).some((key) => !same(form[key], start[key]));

  return { form, set, errors: shown, status, isDirty, posting, submit };
}
