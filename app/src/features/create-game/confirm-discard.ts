import { confirmDestructive } from '@/lib/confirm';

// Create game asks "Discard this game?"; Edit game asks about the changes, since the game itself stays.
export function confirmDiscard(title: string, onDiscard: () => void) {
  confirmDestructive({ title, message: 'Your changes will be lost.', keepLabel: 'Keep editing', confirmLabel: 'Discard' }, onDiscard);
}
