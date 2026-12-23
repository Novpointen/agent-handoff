import { isDeepStrictEqual } from 'node:util';
import { requirements } from '../src/requirements.mjs';
// Reference experiment only. One already-authorized, normalized text snapshot.
// "pack" owns serialization and budgets. Repacking every trial is deliberately
// simple and quadratic. This is not intended for the live request path.
export function plan({ messages, references = [], pack }) {
  const info = requirements(messages, references, messages?.[0]?.threadId);
  if (info.status !== 'indexed') return info;
  if (typeof pack !== 'function' || messages.some(m =>
      m.kind !== m.role + '_message' || m.role === 'control' ||
      m.usageLimitResume || m.compactionCommand)) return { status: 'invalid_source' };
  const { required } = info;
  const chosen = new Set(required);
  function attempt() {
    const rows = messages.filter(m => chosen.has(m.itemId));
    const omitted = messages.filter(m => !chosen.has(m.itemId)).map(m => m.itemId);
    const result = pack(structuredClone(rows), omitted);
    if (result === null) return { status: 'cannot_fit' };
    if (!covers(rows, result?.messages)) return { status: 'pack_changed' };
    return { status: 'planned', packet: result };
  }
  let result = attempt();
  if (result.status !== 'planned') return result;
  for (let i = messages.length - 1; i >= 0; i--) {
    const id = messages[i].itemId;
    if (chosen.has(id)) continue;
    chosen.add(id);
    const trial = attempt();
    if (trial.status === 'cannot_fit') break;
    if (trial.status !== 'planned') return trial;
    result = trial;
  }
  return result;
}

export function covers(expected, actual) {
  return Array.isArray(expected) && Array.isArray(actual) && isDeepStrictEqual(expected, actual);
}
