import { GameFormScreen } from '@/features/create-game/game-form-screen';

export default function CreateGameScreen() {
  return <GameFormScreen title="Create game" submitLabel="Post game" discardTitle="Discard this game?" fallback="/" />;
}
