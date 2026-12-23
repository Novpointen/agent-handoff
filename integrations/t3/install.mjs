// Offline, explicit checkout only. Never download, build or launch the target.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const read = path => readFileSync(new URL(path, import.meta.url));
const hash = data => createHash('sha256').update(data).digest('hex');
const stop = message => { throw new Error(message); };
const usage = 'node integrations/t3/install.mjs --check|--apply|--revert PATH_TO_T3_SOURCE';

function run() {
  const [action, directory, ...extra] = process.argv.slice(2);
  if (action === '--help') return console.log(usage);
  if (!directory || extra.length || !['--check', '--apply', '--revert'].includes(action)) stop(usage);
  const root = realpathSync(directory);
  if (/(^|[\\/])(?:\.t3|[^\\/]+\.app)([\\/]|$)/i.test(root)) stop('Application or data directory refused.');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const git = (args, input) => {
    const r = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args],
      { cwd: root, env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    if (r.status !== 0) stop('Git check failed. Use a clean checkout of the supported tag.');
    return r.stdout.trim();
  };
  const manifest = JSON.parse(read('manifest.json'));
  const patch = read('t3-v0.1.17.patch');
  if (hash(patch) !== manifest.patch) stop('Patch checksum mismatch.');
  if (realpathSync(git(['rev-parse', '--show-toplevel'])) !== root ||
      git(['rev-parse', 'HEAD']) !== manifest.commit) stop('Expected the exact T3 Code v0.1.17 source root.');
  const paths = Object.keys(manifest.files);
  const state = () => {
    let clean = true, applied = true;
    for (const file of paths) {
      let current = root;
      for (const part of file.split('/')) {
        if (!part || part === '..' || part.includes('\\')) stop('Invalid manifest path.');
        current = join(current, part);
        if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) stop('Symlink refused.');
      }
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) stop('Unexpected file type.');
      const actual = stat ? hash(readFileSync(current)) : null;
      clean &&= actual === manifest.files[file].before;
      applied &&= actual === manifest.files[file].after;
    }
    if (!clean && !applied) stop('Modified or mixed files. No automatic overwrite or rollback.');
    return clean ? 'clean' : 'applied';
  };
  const before = state();
  const reverse = before === 'applied';
  if (git(['diff', '--cached', '--name-only', 'HEAD', '--', ...paths])) stop('Unstage target files first.');
  const args = ['apply', '--whitespace=error', ...(reverse ? ['--reverse'] : [])];
  git([...args, '--check', '-'], patch);
  if (action === '--check' || (action === '--apply') === reverse)
    return console.log('T3 Code v0.1.17: ' + before + '. No changes.');
  if (!reverse && git(['status', '--porcelain', '--untracked-files=normal'])) stop('Use a clean T3 checkout.');
  git([...args, '-'], patch);
  const after = state();
  if (before === after) stop('Patch verification failed.');
  console.log('T3 Code v0.1.17: ' + after + '. Rebuild or restart your source server.');
}
try { run(); }
catch (err) {
  console.error(err.code ? 'Cannot read the checkout or patch. Check paths and permissions.' : err.message);
  process.exitCode = 1;
}
