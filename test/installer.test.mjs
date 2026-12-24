import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../integrations/t3/', import.meta.url));
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
const invoke = (action, root) => spawnSync(process.execPath,
  [join(dir, 'install.mjs'), action, root], { encoding: 'utf8' });

test('the T3 patch matches its digest and declared files', () => {
  const patch = readFileSync(join(dir, 't3-v0.1.17.patch'), 'utf8');
  assert.equal(createHash('sha256').update(patch).digest('hex'), manifest.patch);
  const paths = [...patch.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(m => m[1]);
  assert.equal(paths.length, 9);
  const source = readFileSync(join(dir, '../../rules/AgentRules.ts'));
  assert.equal(createHash('sha256').update(source).digest('hex'),
    manifest.files['apps/server/src/orchestration-v2/AgentRules.ts'].after);
  assert.deepEqual(paths.sort(), Object.keys(manifest.files).sort());
  assert.ok(paths.every(p => /^(apps\/server\/src\/orchestration-v2|packages\/(contracts|provider-core)\/src)\//.test(p)));
});

test('installer rejects an unrelated directory without echoing the path', t => {
  const root = mkdtempSync(join(tmpdir(), 'handoff-empty-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = invoke('--apply', root);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.ok(!result.stderr.includes(root));
});

// Explicit opt-in. Never patch the supplied checkout, even temporarily.
const source = process.env.T3_HANDOFF_TEST_SOURCE;
test('apply, check, refuse modified files, then revert in a disposable clone', { skip: !source }, t => {
  const root = mkdtempSync(join(tmpdir(), 'handoff-t3-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args],
    { env, cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('clone', '--local', '--no-hardlinks', '--quiet', '--', realpathSync(source), '.');
  const check = (action, expected) => {
    const r = invoke(action, root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, expected);
  };
  check('--check', /clean/);
  check('--apply', /applied/);
  check('--apply', /No changes/);
  check('--check', /applied/);
  const file = join(root, 'apps/server/src/orchestration-v2/AgentHandoff.ts');
  const contents = readFileSync(file, 'utf8');
  writeFileSync(file, contents + '// local edit\n');
  assert.equal(invoke('--revert', root).status, 1);
  assert.equal(readFileSync(file, 'utf8'), contents + '// local edit\n');
  writeFileSync(file, contents);
  check('--revert', /clean/);
  check('--revert', /No changes/);
  assert.equal(git('status', '--porcelain'), '');
});
