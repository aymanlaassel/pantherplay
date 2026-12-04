import { readFileSync } from 'fs';
import { join } from 'path';

// String checks, not a YAML parse: no YAML parser is a declared dependency of the app.
const ci = readFileSync(join(__dirname, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');

// The lines of one top-level key, e.g. block('on') is everything under `on:` up to the next top-level key.
function block(key: string): string {
  const match = ci.match(new RegExp(`^${key}:.*\\n((?:[ #].*\\n|\\n)*)`, 'm'));
  if (!match) throw new Error(`ci.yml has no top-level "${key}:"`);
  return match[1];
}

test('CI runs on pull requests and on pushes to main only', () => {
  const on = block('on');
  expect(on).toMatch(/^ {2}pull_request:/m);
  expect(on).toMatch(/^ {2}push:\n {4}branches: \[main\]\n/m);
});

test('each merge to main gets its own concurrency group and is never cancelled', () => {
  const concurrency = block('concurrency');
  expect(concurrency).toMatch(/^ {2}group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.sha \}\}$/m);
  expect(concurrency).toMatch(/^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
  expect(concurrency).not.toMatch(/cancel-in-progress: true/);
});

test('app, database and functions jobs all run on push (no job-level if)', () => {
  const jobs = block('jobs');
  for (const job of ['app', 'database', 'functions']) {
    expect(jobs).toMatch(new RegExp(`^ {2}${job}:$`, 'm'));
  }
  expect(jobs).not.toMatch(/^ {4}if:/m);
  expect(jobs).not.toMatch(/event_name|github\.event\.pull_request|'push'/);
});

test('app job bundles the iOS app (smoke test) after the tests', () => {
  const app = block('jobs').match(/^ {2}app:\n((?: {4,}.*\n|\s*#.*\n|\n)*)/m)?.[1] ?? '';
  const tests = app.indexOf('- run: npm test\n');
  // Anchored at step indent so a commented-out step doesn't count.
  const smoke = app.search(/^ {6}- run: npx expo export --platform ios --output-dir \S+/m);
  expect(tests).toBeGreaterThan(-1);
  expect(smoke).toBeGreaterThan(tests);
  expect(app).not.toMatch(/continue-on-error/);
});

test('functions job runs the delete-account Apple unit tests (W8-58)', () => {
  const functions = block('jobs').match(/^ {2}functions:\n((?: {4,}.*\n|\s*#.*\n|\n)*)/m)?.[1] ?? '';
  expect(functions).toMatch(/^ {6}- run: deno test --frozen apple\.test\.ts\n {8}working-directory: supabase\/functions\/delete-account$/m);
  expect(functions).not.toMatch(/continue-on-error/);
});
