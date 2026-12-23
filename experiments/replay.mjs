// Portable demonstration. Only compact JSON is measured, not T3 serialization.
import { scenario, references } from './fixture.mjs';
import { plan, audit } from '../src/handoff.mjs';

const source = {
  scope: { environment: 'demo', threadId: 't-example', branch: 'main',
    revision: '1', handoffId: 'h1', targetSession: 'demo:1' },
  messages: scenario().map(({ threadId, itemId, role, text }) => ({ threadId, itemId, role, text })),
  references,
};
for (const budget of [64000, 32000, 4096]) {
  const result = plan(source, budget);
  if (result.status !== 'planned') {
    console.log(JSON.stringify(result));
    continue;
  }
  const ids = new Set(result.packet.messages.map(m => m.itemId));
  console.log(JSON.stringify({ ...result.report, correction: ids.has('m-002'), definition: ids.has('m-001') }));
  if (budget === 64000) {
    // Simulate a second selector dropping the original correction and definition.
    const reduced = { ...result.packet, messages: result.packet.messages.slice(-10) };
    console.log(JSON.stringify({ stage: 'tail-only', ...audit(source, reduced, 32000) }));
  }
}
