import { readFileSync } from 'fs';
import { join } from 'path';

// `supabase test db` can only see supabase/tests/, so each demo SQL test runs a pasted copy of its
// script (W8-66 to W8-68). This fails if someone edits a script and forgets to paste it into its test.
const supabase = join(__dirname, '..', '..', 'supabase');

function between(text: string, start: RegExp, end: RegExp): string {
  const from = text.search(start);
  const rest = text.slice(from).replace(start, '');
  return rest.slice(0, rest.search(end));
}

test.each([
  ['seed', 'run_seed', 'seed'],
  ['team', 'run_team_script', 'team'],
  ['cleanup', 'demo_cleanup', 'cleanup'],
])('the %s test runs the same code as supabase/demo/%s.sql', (name, fn, tag) => {
  const script = readFileSync(join(supabase, 'demo', `${name}.sql`), 'utf8');
  const test = readFileSync(join(supabase, 'tests', `demo_${name}.test.sql`), 'utf8');
  const scriptBody = between(script, /^do \$\$\n/m, /^\$\$;$/m);
  const testBody = between(test, new RegExp(`^create function pg_temp\\.${fn}\\(\\).*\\$${tag}\\$\\n`, 'm'), new RegExp(`^\\$${tag}\\$;$`, 'm'));
  expect(scriptBody.length).toBeGreaterThan(500);
  expect(testBody).toBe(scriptBody);
});
