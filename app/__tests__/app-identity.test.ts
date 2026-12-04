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

test('app.json links the EAS project under the team Expo org', () => {
  expect(expo.owner).toBe('felipetrujilllos-team');
  expect(expo.extra.eas.projectId).toBe('9e02966a-c300-46bb-b97e-13be2fc26f61');
});

test('image picker asks only for photos, with our text (camera and microphone off)', () => {
  const plugin = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker');
  expect(plugin).toEqual([
    'expo-image-picker',
    {
      photosPermission: 'PantherPlay uses a photo you pick as your profile photo.',
      cameraPermission: false,
      microphonePermission: false,
    },
  ]);
});

test('eas.json has development, preview and production builds', () => {
  const eas = JSON.parse(readFileSync(join(__dirname, '..', 'eas.json'), 'utf8'));
  expect(eas.cli.appVersionSource).toBe('remote');
  expect(eas.build.development).toEqual({ developmentClient: true, distribution: 'internal' });
  expect(eas.build.preview.distribution).toBe('internal');
  expect(eas.build.production.autoIncrement).toBe(true);
});
