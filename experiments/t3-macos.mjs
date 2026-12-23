// Optional reproduction for ONE macOS T3 Code 0.1.17 build.
// Use the app's Electron binary with ELECTRON_RUN_AS_NODE=1, see README.
import assert from 'node:assert/strict';
import { scenario, references } from './fixture.mjs';
import { plan, covers } from './plan.mjs';
import {
  g as selectHistory, c as handoffCoverage, d as historyCost,
} from '/Applications/T3 Code.app/Contents/Resources/app.asar/apps/server/dist/handoffBudget-DabGwAwz.mjs';

const messages = scenario();
const coverage = handoffCoverage({
  threadId: 't-example', coveredRunOrdinals: { from: 1, to: messages.length / 2 },
  items: messages.map(m => ({ id: m.itemId })),
});
const select = (rows, budget, omitted = []) => selectHistory({
  messages: rows, coverage, budget, omittedItems: omitted.length, omittedItemIds: omitted,
});
function candidate(budget, links) {
  return plan({ messages, references: links, pack(rows, omitted) {
    const p = select(rows, budget, omitted);
    // The selector itself may remove rows to meet its reservation.
    if (p.messages.length < rows.length || historyCost(p.messages, p.context) > budget) return null;
    return p;
  } });
}
function report(stage, p) {
  const ids = new Set(p.messages.map(m => m.itemId));
  // IDs count only if the original attribution, text and order survived.
  assert(covers(messages.filter(m => ids.has(m.itemId)), p.messages));
  console.log(JSON.stringify({
    stage, kept: ids.size, costBytes: historyCost(p.messages, p.context),
    missingUsers: messages.filter(m => m.role === 'user' && !ids.has(m.itemId)).length,
    correction: ids.has('m-002'), definition: ids.has('m-001'),
  }));
}

const native = select(messages, 64000);
report('native', native);
assert(native.omittedItemIds.includes('m-002'));
assert(!native.context.includes('m-002'));
assert(native.messages.some(m => m.itemId === 'm-000'));
const usersOnlyWide = candidate(64000, []);
assert.equal(usersOnlyWide.status, 'planned');
report('user-priority-64000', usersOnlyWide.packet);
const usersOnly = candidate(32000, []);
assert.equal(usersOnly.status, 'planned');
report('user-priority-32000', usersOnly.packet);
assert(!usersOnly.packet.messages.some(m => m.itemId === 'm-001'));
const first = candidate(64000, references);
assert.equal(first.status, 'planned');
report('explicit-link', first.packet);
assert(first.packet.messages.some(m => m.itemId === 'm-001'));
assert(first.packet.messages.some(m => m.itemId === 'm-002'));

// Artificial second pass with a smaller budget. This invokes the selector,
// not the full T3 delivery service, and sends nothing to any provider.
const rows = first.packet.messages;
const kept = new Set(rows.map(m => m.itemId));
const omitted = messages.filter(m => !kept.has(m.itemId)).map(m => m.itemId);
const second = select(rows, 32000, omitted);
report('reselected', second);
assert(!covers(rows, second.messages));
assert(!second.messages.some(m => m.itemId === 'm-002'));
const rebuilt = candidate(32000, references);
assert.equal(rebuilt.status, 'planned');
report('replanned', rebuilt.packet);
assert(rebuilt.packet.messages.some(m => m.itemId === 'm-002'));
assert(rebuilt.packet.messages.some(m => m.itemId === 'm-001'));
assert.equal(candidate(4096, references).status, 'cannot_fit');
console.log('4096 bytes -> cannot_fit');
