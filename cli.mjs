#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { TextDecoder } from 'node:util';
import { audit, plan } from './src/handoff.mjs';

const read = path => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(
  readFileSync(path === '-' ? 0 : path)));
const [action, limit, source, candidate, ...extra] = process.argv.slice(2);
const usage = 'node cli.mjs report|plan BYTES SOURCE.json\nnode cli.mjs audit BYTES SOURCE.json PACKET.json';
if (action === '--help') {
  console.log(usage);
} else if (!['report', 'plan', 'audit'].includes(action) || !/^\d+$/.test(limit) ||
    !source || (action === 'audit') !== Boolean(candidate) || extra.length) {
  console.error(usage);
  process.exitCode = 2;
} else {
  let result;
  try {
    const snapshot = read(source);
    result = action === 'audit' ? audit(snapshot, read(candidate), Number(limit))
      : plan(snapshot, Number(limit));
  } catch {
    result = { status: 'input_error' };
  }
  if (result.status === 'planned') {
    // Only explicit plan exports any source material. Keep diagnostics off stdout.
    console.log(JSON.stringify(action === 'plan' ? result.packet :
      { ...result.report, requiredBytes: result.requiredBytes }));
  } else {
    process.exitCode = result.status === 'covered' ? 0 :
      ['invalid_source', 'invalid_budget', 'input_error', 'duplicate_reference', 'unresolved_reference'].includes(result.status) ? 2 : 1;
    const output = action === 'plan' ? console.error : console.log;
    output(JSON.stringify(result));
  }
}
