import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

test('072 retains per-episode Cancer marking through protected booking, read and restore paths', () => {
  assert.equal(process.env.ORL_IC_TEST_C7, '1');
  assert.equal(process.env.ORL_IC_TEST_PORT, '55461');
  assert.match(process.env.ORL_IC_TEST_DATABASE || '', /^orl_cancer_test_[a-z0-9_]+$/);
  const args = ['-X', '-qAt', '-h', '127.0.0.1', '-p', '55461', '-U', 'orl_test_owner',
    '-d', process.env.ORL_IC_TEST_DATABASE, '-v', 'ON_ERROR_STOP=1'];
  const migration = readFileSync(new URL('../../supabase/072_cancer_case_flag.sql', import.meta.url), 'utf8');
  const fixture = readFileSync(new URL('./fixtures/cancer-case-072.sql', import.meta.url), 'utf8');
  const guard = "do $$begin if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461 or session_user<>'orl_test_owner' or current_database() !~ '^orl_cancer_test_' then raise exception 'Disposable local clone required.'; end if; end $$;";
  assert.match(migration, /^begin;\r?$/m);
  assert.match(migration, /\ncommit;\s*$/);
  // Also roll back the migration, so the test can run repeatedly against a 071 fixture.
  const input = [guard, migration.replace(/\ncommit;\s*$/, ''), fixture, 'rollback;'].join('\n');
  try {
    execFileSync(process.env.ORL_IC_TEST_PSQL, args, {input, encoding:'utf8', stdio:['pipe','pipe','pipe']});
  } catch (error) {
    assert.fail(String(error.stderr || error.message));
  }
});
