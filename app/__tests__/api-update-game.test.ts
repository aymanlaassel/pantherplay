// W8-35: updateGame sends every field to the update_game database function.
import { updateGame, type GameChanges } from '@/api/games';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));

const rpc = supabase.rpc as jest.Mock;

const changes: GameChanges = {
  locationId: 'loc-1',
  startsAt: '2026-12-05T23:00:00.000Z',
  durationMinutes: 90,
  maxPlayers: 12,
  skillLevel: 'intermediate',
  notes: 'Bring water',
};

test('calls update_game with the game id and every field', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: null });
  await updateGame('game-1', changes);
  expect(rpc).toHaveBeenCalledWith('update_game', {
    p_game_id: 'game-1',
    p_location_id: 'loc-1',
    p_starts_at: '2026-12-05T23:00:00.000Z',
    p_duration_minutes: 90,
    p_max_players: 12,
    p_skill_level: 'intermediate',
    p_notes: 'Bring water',
  });
});

test("throws the database's message, like 'Only the host can edit this game'", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'Only the host can edit this game' } });
  await expect(updateGame('game-1', changes)).rejects.toThrow('Only the host can edit this game');
});
