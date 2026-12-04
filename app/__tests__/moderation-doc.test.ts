import { readFileSync } from 'fs';
import { join } from 'path';

const docs = join(__dirname, '..', '..', 'docs');
const moderation = readFileSync(join(docs, 'moderation.md'), 'utf8');

test('moderation guide names who checks reports and how fast', () => {
  for (const person of ['Felipe', 'Ayman', 'Bryan', 'Ricky']) expect(moderation).toContain(person);
  expect(moderation).toContain('within 24 hours');
  expect(moderation).toContain('PantherSoft');
});

test('moderation guide has steps for a reported message, game and player', () => {
  for (const heading of ['### A reported message', '### A reported game', '### A reported player']) {
    expect(moderation).toContain(heading);
  }
  expect(moderation).toContain('delete from public.messages');
  expect(moderation).toContain("set status = 'cancelled'");
  expect(moderation).toContain('public.delete_account(');
});

test('handover guide links to the moderation guide', () => {
  expect(readFileSync(join(docs, 'HANDOVER.md'), 'utf8')).toContain('(./moderation.md)');
});

test('the ban uses a real date, not infinity (sign-in breaks with a server error on infinity)', () => {
  expect(moderation).toContain("banned_until = now() + interval '100 years'");
  expect(moderation).not.toContain("banned_until = 'infinity'");
});

test('cancelling a game says to stop if the host already cancelled it', () => {
  expect(moderation).toContain("select status from public.games where id = '<game id>'");
});
