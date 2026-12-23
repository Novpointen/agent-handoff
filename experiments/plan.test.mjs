import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenario, references } from './fixture.mjs';
import { plan, covers } from './plan.mjs';

const messages = scenario(2);
const within = n => rows => rows.length > n ? null : { messages: rows };
const run = (n, links = references) => plan({ messages, references: links, pack: within(n) });
const ids = x => x.packet.messages.map(m => m.itemId);

test('an explicit reference survives and rows retain source order', () => {
  assert.deepEqual(ids(run(6)), ['m-000', 'm-001', 'm-002', 'm-004', 'm-006', 'm-008']);
});
test('implicit references are not guessed', () => {
  assert(!ids(run(6, [])).includes('m-001'));
});
test('a second pass may remove the correction, so replan from source', () => {
  const first = run(9).packet.messages;
  assert(!first.slice(-6).includes(messages[2]));
  assert(ids(run(6)).includes('m-002'));
});
test('a missing source or target reference cannot be certified', () => {
  for (const edge of [{ from: 'm-002', to: '?' }, { from: '?', to: 'm-001' }])
    assert.equal(run(10, [edge]).status, 'unresolved_reference');
});
test('too little room yields no partial candidate', () => {
  assert.deepEqual(run(5), { status: 'cannot_fit' });
});
test('same ID with changed body, order, attribution or duplicate fails', () => {
  for (const patch of [{ text: '' }, { role: 'assistant' }, { threadId: 'other' }])
    assert(!covers(messages, [{ ...messages[0], ...patch }, ...messages.slice(1)]));
  assert(!covers(messages, messages.toReversed()));
  assert(!covers(messages, [...messages, messages[0]]));
});
test('reject duplicate IDs and mixed threads before packing', () => {
  for (const m of [messages[1], { ...messages[1], itemId: 'new', threadId: 'other' }])
    assert.equal(plan({ messages: [...messages, m], pack: assert.fail }).status, 'invalid_source');
});
test('replanning is deterministic and leaves the input unchanged', () => {
  const before = structuredClone(messages);
  assert.deepEqual(run(8), run(8));
  assert.deepEqual(messages, before);
});
test('a packer cannot rewrite its input, add fields or silently select a subset', () => {
  const before = structuredClone(messages);
  for (const mutate of [rows => { rows[0].text = 'changed'; },
    rows => { rows[0].extra = true; }, rows => rows.pop()]) {
    const result = plan({ messages, pack(rows) { mutate(rows); return { messages: rows }; } });
    assert.deepEqual(result, { status: 'pack_changed' });
    assert.deepEqual(messages, before);
  }
});
