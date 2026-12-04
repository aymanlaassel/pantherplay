// Edit game (W8-36): the host changes their game with the Create game form, filled in with its details.
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { updateGame } from '@/api/games';
import { GameFormScreen } from '@/features/create-game/game-form-screen';
import { MIN_PLAYERS } from '@/features/create-game/options';
import { saveErrorText } from '@/features/create-game/post-error';
import { toGameForm } from '@/features/create-game/to-game-form';
import { toNewGame } from '@/features/create-game/to-new-game';
import type { GameForm } from '@/features/create-game/validate';
import { DetailMessage } from '@/features/game-detail/detail-message';
import { useGame } from '@/features/game-detail/use-game';
import { canEditGame } from '@/lib/game-state';
import { useMounted } from '@/lib/use-mounted';

export default function EditGameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { game, status, retry } = useGame(id);
  const isMounted = useMounted();
  // A page opened directly (web refresh) has no screen behind it, so fall back to the game's page.
  const fallback: Href = `/game/${id}`;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(fallback));

  if (status === 'loading') return <DetailMessage onBack={goBack} />;
  if (status === 'error') return <DetailMessage message="Couldn't load this game." onBack={goBack} onRetry={retry} />;
  if (!game) return <DetailMessage message="Game not found" onBack={goBack} />;
  if (!game.isHost) return <DetailMessage message="Only the host can edit this game." onBack={goBack} />;
  if (!canEditGame(game)) return <DetailMessage message="This game can't be edited anymore." onBack={goBack} />;

  // Game detail loads the game again when it's back in view, so it shows the new details.
  const save = async (form: GameForm) => {
    const { sport, ...changes } = toNewGame(form);
    // The form's Date drops the microseconds Postgres keeps, so an untouched time goes back exactly as
    // it came. Otherwise the database sees a new time and tells players the host changed it.
    const sameTime = form.startsAt.getTime() === new Date(game.startsAt).getTime();
    await updateGame(id, sameTime ? { ...changes, startsAt: game.startsAt } : changes);
    // They may have gone back while it was saving (Android's back button).
    if (isMounted()) goBack();
  };

  return (
    <GameFormScreen
      title="Edit game"
      submitLabel="Save changes"
      discardTitle="Discard your changes?"
      fallback={fallback}
      initial={() => toGameForm(game)}
      save={{ save, errorText: saveErrorText }}
      sportLocked
      // The database refuses fewer spots than players already joined (the host counts), so the
      // stepper stops there instead of failing on Save (W8-49).
      minPlayers={Math.max(MIN_PLAYERS, game.spotsFilled)}
    />
  );
}
