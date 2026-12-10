// Spec checklist, Security: "Inspect frontend bundle and repository for API key exposure."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// What a real Anthropic API key looks like. Short fake values in tests don't match.
const KEY_PATTERN = /sk-ant-[A-Za-z0-9_-]{20,}/;

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

// Every file in a folder, including subfolders.
function filesIn(folder) {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesIn(full) : [full];
  });
}

test('no file tracked by git contains an API key', () => {
  const tracked = git('ls-files').split('\n').filter(Boolean);
  const leaks = tracked.filter((file) => {
    const full = path.join(ROOT, file);
    return existsSync(full) && KEY_PATTERN.test(readFileSync(full, 'utf8'));
  });
  assert.deepEqual(leaks, []);
});

test('server/.env is ignored by git and was never committed', () => {
  // check-ignore exits with an error when the file is NOT ignored.
  assert.doesNotThrow(() => git('check-ignore', '-q', 'server/.env'));
  assert.equal(git('log', '--all', '--format=%h', '--', 'server/.env').trim(), '');
});

test('the React code never reads the API key', () => {
  const clientFiles = filesIn(path.join(ROOT, 'client/src'));
  const offenders = clientFiles.filter((file) => /ANTHROPIC|api\.anthropic\.com/i.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('the built frontend bundle has no API key (when it has been built)', (t) => {
  const dist = path.join(ROOT, 'client/dist');
  if (!existsSync(dist)) {
    t.skip('client/dist does not exist. Run "npm run build" in client to include this check.');
    return;
  }
  const leaks = filesIn(dist).filter((file) => KEY_PATTERN.test(readFileSync(file, 'utf8')));
  assert.deepEqual(leaks, []);
});
