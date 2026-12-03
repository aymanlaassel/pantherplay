import { readFileSync } from 'fs';
import { join } from 'path';

import { primitives } from '@/theme';

const { expo } = JSON.parse(readFileSync(join(__dirname, '..', 'app.json'), 'utf8'));

test('app.json has the real name and slug', () => {
  expect(expo.name).toBe('PantherPlay');
  expect(expo.slug).toBe('pantherplay');
  expect(expo.scheme).toBe('pantherplay');
});

test('app.json sets the same bundle id on iOS and Android', () => {
  expect(expo.ios.bundleIdentifier).toBe('edu.fiu.pantherplay');
  expect(expo.android.package).toBe('edu.fiu.pantherplay');
});

test('Android adaptive icon background is the brand navy', () => {
  expect(expo.android.adaptiveIcon.backgroundColor).toBe(primitives.navy[900]);
  // Expo uses backgroundImage instead of the color when both are set.
  expect(expo.android.adaptiveIcon.backgroundImage).toBeUndefined();
});
