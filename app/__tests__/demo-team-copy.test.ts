// W8-67: `supabase test db` can only read files inside supabase/tests, so the demo team test runs
// a copy of supabase/demo/team.sql kept in supabase/tests/demo/. This fails if the two drift apart,
// so the SQL test always checks the real script. Fix it with:
//   cp supabase/demo/team.sql supabase/tests/demo/team.sql.copy
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');

test('the SQL test copy of team.sql matches the real script', () => {
  expect(read('supabase/tests/demo/team.sql.copy')).toBe(read('supabase/demo/team.sql'));
});
