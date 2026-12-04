import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

// W8-61: docs/app-store.md records every App Store Connect answer so PantherSoft can update them later.
const root = join(__dirname, '..', '..');
const doc = readFileSync(join(root, 'docs', 'app-store.md'), 'utf8');

test('app store doc has every section', () => {
  for (const heading of ['App info', 'Privacy label', 'Age rating', 'Review notes', 'Screenshots', 'URLs']) {
    expect(doc).toContain(`## ${heading}`);
  }
  expect(doc).toContain('edu.fiu.pantherplay');
});

test('privacy label says no tracking and ties to the Privacy Policy', () => {
  expect(doc).toContain('Tracking: No');
  expect(doc).toContain('legal/privacy-policy.md');
  for (const type of ['Name', 'Email Address', 'Photos or Videos', 'Emails or Text Messages', 'User ID', 'Device ID']) {
    expect(doc).toContain(`**${type}**`);
  }
});

test('age rating is 18+ with user content and chat answered', () => {
  expect(doc).toContain('**Target: 18+.**');
  expect(doc).toContain('| **User-Generated Content** | **Yes** |');
  expect(doc).toContain('| Guns or Other Weapons | None |');
  expect(doc).toContain('| Loot Boxes | No |');
  expect(doc).toContain('| **Messaging and Chat** | **Yes** |');
});

test('review notes cover sign-in, report, block and delete account', () => {
  const notes = doc.slice(doc.indexOf('## Review notes'), doc.indexOf('## Screenshots'));
  for (const text of ['Continue with Apple', 'Report', 'Block', 'Delete account', 'docs/moderation.md']) {
    expect(notes).toContain(text);
  }
});

test('screenshots list the size and the five Figma titles', () => {
  expect(doc).toContain('1290×2796');
  for (const title of [
    'Find a game on campus',
    'Grab a spot before it fills',
    'Host a game in seconds',
    'Chat with your squad',
    'Your sports. Your level.',
  ]) {
    expect(doc).toContain(`| ${title} |`);
  }
});

test('every code file the doc cites exists', () => {
  const paths = [...doc.matchAll(/`((?:app|supabase)\/[^`\s]+\.(?:ts|tsx|json|sql))`/g)].map((m) => m[1]);
  expect(paths.length).toBeGreaterThan(5);
  expect(paths.filter((path) => !existsSync(join(root, path)))).toEqual([]);
});
