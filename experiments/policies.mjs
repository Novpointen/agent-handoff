// Optional source-level probes. Only point this script at reviewed checkouts.
// Each selector uses its own budget model. No agent or hosted service is started.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scenario, references } from './fixture.mjs';
import { plan } from '../src/handoff.mjs';

if (process.argv.length !== 4) {
  console.error('node experiments/policies.mjs PATH_TO_CONTEXT_BRIDGE PATH_TO_RESUME_FROM');
  process.exit(2);
}
const load = (root, path) => import(pathToFileURL(resolve(root, path)));
const bridge = await load(process.argv[2], 'src/delta.mjs');
const { createTransferRules } = await load(process.argv[3], 'src/import/transfer/rules.ts');

for (const variant of ['short-users', 'long-user', 'repeated-logs']) {
  const messages = scenario().map(({ threadId, itemId, role, text }) => ({ threadId, itemId, role, text }));
  if (variant === 'long-user') messages[4].text += '附录'.repeat(12000);
  if (variant === 'repeated-logs') {
    for (let i = 4; i < 32; i += 2) messages[i].text += 'x'.repeat(4500);
  }
  function report(policy, rows) {
    if (!rows) return console.log(JSON.stringify({ variant, policy, blocked: true }));
    const includes = i => rows.some(m => m.itemId === messages[i].itemId && m.text === messages[i].text);
    console.log(JSON.stringify({ variant, policy, kept: rows.length, initial: includes(0),
      definition: includes(1), correction: includes(2), latest: includes(100) }));
  }
  const sections = { fromAgent: 'codex', conversation: messages, decisions: [], work: [], next: [] };
  const [stream] = bridge.planDelta(sections, 64000);
  report('bridge-conversation', stream.kept);
  const checkpoint = bridge.composeFullContext(sections);
  console.log(JSON.stringify({ variant, policy: 'bridge-full-text',
    initial: checkpoint.includes(messages[0].text), definition: checkpoint.includes(messages[1].text),
    correction: checkpoint.includes(messages[2].text), latest: checkpoint.includes(messages[100].text) }));
  // Inject a transparent character estimator to isolate pinning. These units are NOT bytes.
  const session = {
    provenance: { ref: { agent: 'codex', home: 'demo', id: 's' }, repo: { changedPaths: [] } },
    turns: messages.map(({ role, text }, index) => ({ index, role, text, kind: 'message', toolCall: null })),
  };
  const transfer = createTransferRules().apply(session, { agent: 'pi', windowTokens: 64000 },
    { budgetShare: 0.3, pinnedRecentTurns: 5 }, { estimate: text => text.length });
  report('resume-pins', transfer.blockedReason ? null :
    transfer.turns.map(t => ({ itemId: messages[t.index].itemId, text: t.text })));
  const scope = { environment: 'demo', threadId: 't-example', branch: 'main',
    revision: '1', handoffId: 'h1', targetSession: 'demo:1' };
  const plain = plan({ scope, messages, references: [] }, 64000);
  report('agent-handoff-no-links', plain.packet?.messages);
  const result = plan({ scope, messages, references }, 64000);
  report('agent-handoff', result.packet?.messages);
}
