// W8-34: Create game only offers the spots for the chosen sport.
// Mock spots (src/mock/locations-api.ts): Panther Field is for soccer and flag football,
// Rec Center Courts for basketball and volleyball.
import { fireEvent, render, screen } from '@testing-library/react-native';

import CreateGameScreen from '@/app/game/create';
import { postErrorText, WRONG_SPORT } from '@/features/create-game/post-error';

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('@/api/games', () => ({ createGame: jest.fn() }));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/locations', () => require('@/mock/locations-api'));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const selected = (name: string) => screen.getByRole('button', { name }).props.accessibilityState.selected;

test('every spot shows until a sport is picked', async () => {
  await render(<CreateGameScreen />);
  expect(await screen.findByText('Panther Field')).toBeTruthy();
  expect(screen.getByText('Rec Center Courts')).toBeTruthy();
});

test('picking a sport filters the spot list', async () => {
  await render(<CreateGameScreen />);
  await fireEvent.press(screen.getByText('Basketball'));
  expect(await screen.findByText('Rec Center Courts')).toBeTruthy();
  expect(screen.queryByText('Panther Field')).toBeNull();

  await fireEvent.press(screen.getByText('Soccer'));
  expect(await screen.findByText('Panther Field')).toBeTruthy();
  expect(screen.queryByText('Rec Center Courts')).toBeNull();
});

test('switching to a sport the picked spot is not for clears the spot', async () => {
  await render(<CreateGameScreen />);
  await fireEvent.press(screen.getByText('Soccer'));
  await fireEvent.press(await screen.findByText('Panther Field'));
  expect(selected('Panther Field')).toBe(true);

  await fireEvent.press(screen.getByText('Basketball'));
  await screen.findByText('Rec Center Courts');
  await fireEvent.press(screen.getByText('Flag Football'));
  await screen.findByText('Panther Field');
  expect(selected('Panther Field')).toBe(false);
});

test('switching to a sport the picked spot is also for keeps the spot', async () => {
  await render(<CreateGameScreen />);
  await fireEvent.press(screen.getByText('Soccer'));
  await fireEvent.press(await screen.findByText('Panther Field'));
  await fireEvent.press(screen.getByText('Flag Football'));
  await screen.findByText('Panther Field');
  expect(selected('Panther Field')).toBe(true);
});

test("the database's wrong-sport message is shown with a hint", () => {
  expect(postErrorText(new Error(WRONG_SPORT))).toBe("That spot isn't for that sport. Pick another place.");
});
