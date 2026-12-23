import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { plan, audit } from '../src/handoff.mjs';

const path = new URL('../examples/snapshot.json', import.meta.url);
const source = JSON.parse(readFileSync(path, 'utf8'));
const full = () => plan(source, 1000).packet;
const bytes = value => Buffer.byteLength(JSON.stringify(value));

test('preserve the correction and definition together, omit synthetic continuation', () => {
  const result = plan(source, 420);
  assert.deepEqual(result.packet.messages.map(m => m.itemId), ['1', '2', '3']);
  assert.equal(result.report.bytes, 417);
  assert.equal(full().messages.length, 4);
  assert.equal(audit(source, source, 1000).status, 'unexpected_message');
});

test('check actual content after reselection and rebuild from the original snapshot', () => {
  const packet = full();
  packet.messages.splice(1, 2);
  const result = audit(source, packet, 420);
  assert.deepEqual(result.issues, ['missing_users', 'missing_targets']);
  assert.equal(result.missingUsers, 1);
  assert.equal(result.missingTargets, 1);
  assert.equal(audit(source, plan(source, 420).packet, 420).status, 'covered');
});

test('reject changed text or attribution even with the original ID', () => {
  for (const change of [{ text: 'Send now' }, { role: 'assistant' }, { threadId: 't2' }, { more: true }]) {
    const packet = full();
    Object.assign(packet.messages[2], change);
    const result = audit(source, packet, 1000);
    assert.deepEqual(result.issues, ['message_changed', 'missing_users']);
    assert(!JSON.stringify(result).includes('Send now'));
  }
});

test('out-of-scope, duplicate and reordered records are rejected', () => {
  const { messages } = full();
  for (const [rows, status] of [
    [[...messages, { itemId: 'other' }], 'unexpected_message'],
    [[...messages, messages[0]], 'duplicate_message'],
    [messages.toReversed(), 'out_of_order'],
  ]) assert.equal(audit(source, { ...full(), messages: rows }, 1000).status, status);
});

test('snapshot and target are checked against current host input', () => {
  for (const key of Object.keys(source.scope)) {
    const packet = full();
    packet.scope[key] += '-stale';
    assert.equal(audit(source, packet, 1000).status, 'scope_changed');
  }
  const packet = full();
  packet.references.length = 0;
  assert.deepEqual(audit(source, packet, 1000).issues, ['references_changed']);
});

test('reject invalid scopes, extra fields, mixed threads and malformed sources', () => {
  for (const value of [null, {}, []])
    assert.equal(plan(value, 1000).status, 'invalid_source');
  for (const invalid of [{ messages: [] }, { scope: {} }, { log: 'extra' },
    { messages: [null] }, { references: [null] }, { references: {} },
    { messages: [...source.messages, source.messages[0]] },
    ...[{ threadId: 't2' }, { role: 'system' }, { itemId: 42 }, { text: null },
      { usageLimitResume: true }].map(p => ({ messages: [{ ...source.messages[0], ...p }] })),
  ]) assert.equal(plan({ ...source, ...invalid }, 1000).status, 'invalid_source');
  for (const packet of [null, {}, { ...full(), note: 'extra' }])
    assert.equal(audit(source, packet, 1000).status, 'invalid_packet');
});

test('reject unknown, self, future, control or non-user reference origins', () => {
  for (const [from, to] of [['?', '2'], ['3', '?'], ['3', '3'], ['1', '2'], ['3', '5'], ['4', '1']])
    assert.equal(plan({ ...source, references: [{ from, to }] }, 1000).status, 'unresolved_reference');
});

test('zero or invalid budget cannot create an accidental partial handoff', () => {
  for (const n of [-1, Infinity, NaN, 3.5, undefined, '417'])
    assert.equal(plan(source, n).status, 'invalid_budget');
  assert.deepEqual(plan(source, 0), { status: 'cannot_fit', requiredBytes: 417, budget: 0, overBy: 417 });
  assert.deepEqual(audit(source, full(), 420).issues, ['over_budget']);
});

test('UTF-8, JSON escapes, one-byte boundary and isolated packet copies', () => {
  const data = structuredClone(source);
  data.messages[2].text = '撤回 🐾 "A"\n/compact';
  const { requiredBytes } = plan(data, 4096);
  const result = plan(data, requiredBytes);
  assert.equal(bytes(result.packet), requiredBytes);
  assert.equal(plan(data, requiredBytes - 1).overBy, 1);
  result.packet.messages[2].text = 'changed';
  assert.notEqual(data.messages[2].text, 'changed');
});

test('all budgets across a fixture agree with measured cost and preserve every required row', () => {
  const data = structuredClone(source);
  data.messages.push({ ...data.messages[3], itemId: '6', text: 'long'.repeat(45) });
  for (let budget = 0; budget <= bytes(data); budget++) {
    const result = plan(data, budget);
    if (budget < 417) { assert.equal(result.status, 'cannot_fit'); continue; }
    assert.equal(result.status, 'planned');
    assert.equal(result.report.bytes, bytes(result.packet));
    assert.ok(result.report.bytes <= budget);
    assert.deepEqual(result.packet.messages.slice(0, 3), data.messages.slice(0, 3));
  }
});

test('CLI never prints source text in reports or failed exports', () => {
  const cli = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8', input: 'broken private document' });
  const report = cli('report', '420', 'examples/snapshot.json');
  assert.equal(report.status, 0);
  assert(!report.stdout.includes('Preview A'));
  const fail = cli('plan', '10', 'examples/snapshot.json');
  assert.equal(fail.status, 1);
  assert.equal(fail.stdout, '');
  assert.equal(JSON.parse(fail.stderr).status, 'cannot_fit');
  const invalid = cli('audit', '420', 'examples/snapshot.json', '-');
  assert.equal(invalid.status, 2);
  assert(!(invalid.stderr + invalid.stdout).includes('private'));
});

test('no user records produces no certificate or packet', () => {
  for (const messages of [[source.messages[4]], [source.messages[1]]]) {
    const range = { ...source, messages, references: [] };
    assert.deepEqual(plan(range, 1000), { status: 'no_user_messages' });
    assert.equal(audit(range, { ...range, messages: [] }, 1000).status, 'no_user_messages');
  }
});

test('real text identical to a control message is protected by its origin', () => {
  const data = structuredClone(source);
  data.messages[0].text = data.messages[4].text;
  const candidate = plan(data, 1000).packet;
  assert(candidate.messages.some(m => m.itemId === '1'));
  assert(!candidate.messages.some(m => m.itemId === '5'));
});

test('a distant explicit quote stays intact even behind large unrelated replies', () => {
  const data = structuredClone(source);
  data.messages.splice(2, 0, ...Array.from({ length: 100 }, (_, i) => ({
    ...source.messages[3], itemId: 'filler-' + i, text: 'x'.repeat(1024),
  })));
  assert.deepEqual(plan(data, 417).packet.messages, source.messages.slice(0, 3));
  data.references = [];
  assert(!plan(data, 350).packet.messages.some(m => m.itemId === '2'));
});

test('oversized user content blocks rather than silently producing a tail', () => {
  const data = structuredClone(source);
  data.messages[0].text = 'x'.repeat(70_000);
  const result = plan(data, 64000);
  assert.equal(result.status, 'cannot_fit');
  assert(!('packet' in result));
  assert.equal(result.requiredBytes - 64000, result.overBy);
});

test('do not skip an oversized recent reply to reintroduce a stale proposal', () => {
  const data = structuredClone(source);
  data.references = [];
  data.messages[3].text = 'replacement'.repeat(500);
  const packet = plan(data, 1000).packet;
  assert.deepEqual(packet.messages.map(m => m.itemId), ['1', '3']);
  assert.equal(audit(data, packet, 1000).omitted, 2);
});

test('duplicate edges cannot inflate required bytes', () => {
  const data = structuredClone(source);
  data.references.push({ ...data.references[0] });
  assert.equal(plan(data, 1000).status, 'duplicate_reference');
});

test('a missing quoted user counts only once in the required total', () => {
  const data = { ...source, references: [{ from: '3', to: '1' }] };
  const packet = plan(data, 1000).packet;
  packet.messages.shift();
  const report = audit(data, packet, 1000);
  assert.equal(report.missingUsers, 1);
  assert.equal(report.missingTargets, 1);
  assert.equal(report.missingRequired, 1);
});

test('invalid packet values cannot crash the reporting path', () => {
  const packet = full();
  packet.messages[0].text = 1n;
  assert.deepEqual(audit(source, packet, 1000), { status: 'invalid_packet' });
});
