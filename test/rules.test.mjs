import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../rules/check.mjs', import.meta.url));
const example = fileURLToPath(new URL('../rules/example.json', import.meta.url));
const check = file => spawnSync(process.execPath, [checker, file], { encoding: 'utf8' });
const supportsTS = { skip: !process.features.typescript };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'synthetic-rules-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'preferences.json');
}
const encode = (...lines) => JSON.stringify({ version: 1, shareWithBoth: lines });

test('the public profile checker prints only the exact content digest', supportsTS, () => {
  const result = check(example);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trim(), createHash('sha256').update(readFileSync(example)).digest('hex'));
});

test('both providers get the same approved version until a changed file is reapproved', supportsTS, async t => {
  const { approvedRules } = await import('../rules/AgentRules.ts');
  const file = fixture(t);
  assert.equal(await approvedRules(), '');
  assert.equal(await approvedRules(file), null);
  assert.equal(await approvedRules(undefined, 'a'.repeat(64)), null);
  writeFileSync(file, encode('Synthetic rule', '暂停 /send'));
  const digest = check(file).stdout.trim();
  const first = await approvedRules(file, digest);
  assert.ok(first.endsWith('Synthetic rule\n- 暂停 /\u2060send'));
  assert.equal(await approvedRules(file, digest), first);
  writeFileSync(file, encode('Updated rule'));
  assert.equal(await approvedRules(file, digest), null);
  assert.ok((await approvedRules(file, check(file).stdout.trim())).endsWith('Updated rule'));
  assert.ok(!first.includes('Updated'));
});

test('reject invalid profiles, byte overflows and non-files without exposing paths or text', supportsTS, async t => {
  const { readAgentRules } = await import('../rules/AgentRules.ts');
  const file = fixture(t);
  for (const bytes of [
    '{', 'null', '{}', Buffer.from([255]), encode(), encode(''), encode('  '),
    encode('line\nbreak'), encode('a', 'a'), encode('x'.repeat(8193)), encode('文'.repeat(1400)),
    encode('hidden\u202e'), encode('bad\ud800'), encode(...Array.from({length:17}, (_,i)=>String(i))),
    JSON.stringify({version:2,shareWithBoth:['preview']}),
    JSON.stringify({version:1,shareWithBoth:['preview'],private:'secret'}),
    encode('DO_NOT_ECHO', 42),
  ]) {
    writeFileSync(file, bytes);
    assert.equal(await readAgentRules(file), null);
  }
  const error = check(file);
  assert.equal(error.status, 1);
  assert.equal(error.stdout, '');
  assert.ok(!error.stderr.includes(file) && !error.stderr.includes('DO_NOT_ECHO'));
  assert.equal(await readAgentRules('relative.json'), null);
  assert.equal(await readAgentRules(file + '.missing'), null);
  assert.equal(await readAgentRules(tmpdir()), null);
  if (process.platform !== 'win32') {
    symlinkSync(example, file + '.link');
    assert.equal(await readAgentRules(file + '.link'), null);
  }
});
