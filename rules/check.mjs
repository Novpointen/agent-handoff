// Run with the Node version pinned by T3 Code. Writes only the digest to stdout.
import { readAgentRules } from './AgentRules.ts';

const [path, ...extra] = process.argv.slice(2);
const rules = path && !extra.length ? await readAgentRules(path) : null;
if (!rules) {
  console.error('Invalid rules. Check the absolute path, file type, UTF-8, version, fields and size.');
  process.exitCode = 1;
} else {
  console.log(rules.digest);
}
