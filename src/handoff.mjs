import { isDeepStrictEqual as equal } from 'node:util';
import { requirements, id } from './requirements.mjs';

const scopeKeys = ['environment', 'threadId', 'branch', 'revision', 'handoffId', 'targetSession'];
const exact = (obj, keys) => obj !== null && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const envelope = obj => exact(obj, ['scope', 'messages', 'references'])
  && Array.isArray(obj.messages) && Array.isArray(obj.references);
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const missing = (required, seen) => {
  let count = 0;
  for (const key of required) if (!seen.has(key)) count++;
  return count;
};

function prepare(source, budget) {
  if (!Number.isSafeInteger(budget) || budget < 0) return { status: 'invalid_budget' };
  if (!envelope(source) || !exact(source.scope, scopeKeys) ||
      !scopeKeys.every(key => id(source.scope[key])) ||
      !source.messages.every(m => exact(m, ['itemId', 'threadId', 'role', 'text'])) ||
      !source.references.every(e => exact(e, ['from', 'to']))) return { status: 'invalid_source' };
  return requirements(source.messages, source.references, source.scope.threadId);
}

// Compare the actual last candidate to the trusted original, not to an earlier plan.
// The report never includes bodies, identifiers, paths, or the original input.
export function audit(source, packet, budget) {
  const info = prepare(source, budget);
  if (info.status !== 'indexed') return info;
  if (!envelope(packet)) return { status: 'invalid_packet' };
  if (!equal(source.scope, packet.scope)) return { status: 'scope_changed' };
  const issues = new Set();
  if (!equal(source.references, packet.references)) issues.add('references_changed');
  const seen = new Set(), valid = new Set();
  let last = -1;
  for (const m of packet.messages) {
    const entry = info.index.get(m?.itemId);
    if (!entry || entry.row.role === 'control') return { status: 'unexpected_message' };
    if (seen.has(m.itemId)) return { status: 'duplicate_message' };
    seen.add(m.itemId);
    if (entry.position <= last) return { status: 'out_of_order' };
    last = entry.position;
    if (equal(entry.row, m)) valid.add(m.itemId);
    else issues.add('message_changed');
  }
  const missingUsers = missing(info.users, valid);
  const missingTargets = missing(info.targets, valid);
  let cost;
  try {
    cost = bytes(packet);
  } catch {
    return { status: 'invalid_packet' };
  }
  const omitted = source.messages.length - seen.size -
    source.messages.filter(m => m.role === 'control').length;
  if (missingUsers) issues.add('missing_users');
  if (missingTargets) issues.add('missing_targets');
  if (cost > budget) issues.add('over_budget');
  return { status: issues.size ? 'rejected' : 'covered', issues: [...issues],
    missingUsers, missingTargets, missingRequired: missing(info.required, valid), omitted, kept: seen.size, bytes: cost, budget };
}

// Exact compact JSON cost: rows add their encoded bytes plus one separator
// unless the array was empty. This rule is specific to this public format.
export function plan(source, budget) {
  const info = prepare(source, budget);
  if (info.status !== 'indexed') return info;
  const { scope, messages, references } = source;
  const chosen = new Set(info.required);
  const selected = () => messages.filter(m => chosen.has(m.itemId));
  const requiredBytes = bytes({ scope, messages: selected(), references });
  if (requiredBytes > budget)
    return { status: 'cannot_fit', requiredBytes, budget, overBy: requiredBytes - budget };
  let remaining = budget - requiredBytes;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'assistant' || chosen.has(m.itemId)) continue;
    const cost = bytes(m) + Number(chosen.size > 0);
    // Preserve a continuous optional tail. Skipping a newer long correction
    // to fit a stale short proposal would give a misleading history.
    if (cost > remaining) break;
    chosen.add(m.itemId);
    remaining -= cost;
  }
  const packet = structuredClone({ scope, messages: selected(), references });
  const report = audit(source, packet, budget);
  if (report.status !== 'covered') return report;
  return { status: 'planned', packet, report, requiredBytes };
}
