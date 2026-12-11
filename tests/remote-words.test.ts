/**
 * The GIT menu says what is known about commits no remote branch holds (#33): "on no remote" only when
 * the repository has none, "not pushed" when the branch has an upstream, and "origin was never fetched"
 * when a remote was added but has no branches here. Real repositories, made with git in a temp folder.
 */
import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

import { gitRemoteFacts, unpushedWords } from '../src/index';

const skip = spawnSync('git', ['--version']).status === 0 ? false : 'git is not here';
const temps: string[] = [];
after(() => { for (const d of temps) fs.rmSync(d, { recursive: true, force: true }); });

const ENV = { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
function repo(): { dir: string; root: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'git-remote-words-'));
  temps.push(root);
  const dir = path.join(root, 'site1');
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a'), '1');
  git(dir, 'add', 'a');
  git(dir, 'commit', '-q', '-m', 'one');
  return { dir, root };
}
function bare(root: string): string {
  const b = path.join(root, 'origin.git');
  git(root, 'init', '-q', '--bare', b);
  return b;
}

test('no remote at all: "on no remote", and says the repository has none', { skip }, () => {
  const { dir } = repo();
  const f = gitRemoteFacts(dir, 'main');
  assert.deepStrictEqual(f, { remotes: [], fetched: [], upstream: false });
  assert.strictEqual(unpushedWords(1, f), '1 commit(s) on no remote: the repository has none');
});

test('origin added and never fetched: says origin was never fetched, not "on no remote"', { skip }, () => {
  const { dir, root } = repo();
  git(dir, 'remote', 'add', 'origin', bare(root));
  const f = gitRemoteFacts(dir, 'main');
  assert.deepStrictEqual(f, { remotes: ['origin'], fetched: [], upstream: false });
  assert.strictEqual(unpushedWords(1, f), '1 commit(s) on no remote branch (origin was never fetched)');
});

test('pushed with an upstream, then a new commit: "not pushed"', { skip }, () => {
  const { dir, root } = repo();
  git(dir, 'remote', 'add', 'origin', bare(root));
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  fs.writeFileSync(path.join(dir, 'a'), '2');
  git(dir, 'commit', '-q', '-am', 'two');
  const f = gitRemoteFacts(dir, 'main');
  assert.deepStrictEqual(f, { remotes: ['origin'], fetched: ['origin'], upstream: true });
  assert.strictEqual(unpushedWords(1, f), '1 commit(s) not pushed');
});

test('a new branch never pushed, with origin fetched: "this branch was never pushed"', { skip }, () => {
  const { dir, root } = repo();
  git(dir, 'remote', 'add', 'origin', bare(root));
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'switch', '-q', '-c', 'feature');
  fs.writeFileSync(path.join(dir, 'b'), '1');
  git(dir, 'add', 'b');
  git(dir, 'commit', '-q', '-m', 'feature');
  const f = gitRemoteFacts(dir, 'feature');
  assert.strictEqual(f.upstream, false);
  assert.deepStrictEqual(f.fetched, ['origin']);
  assert.strictEqual(unpushedWords(1, f), '1 commit(s) on no remote branch (this branch was never pushed)');
});

test('packed remote-tracking refs count as fetched, and a linked worktree reads the shared config', { skip }, () => {
  const { dir, root } = repo();
  git(dir, 'remote', 'add', 'origin', bare(root));
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'pack-refs', '--all');
  assert.deepStrictEqual(gitRemoteFacts(dir, 'main').fetched, ['origin']);
  const wt = path.join(root, 'wt');
  git(dir, 'worktree', 'add', '-q', '-b', 'side', wt);
  const f = gitRemoteFacts(wt, 'side');
  assert.deepStrictEqual(f.remotes, ['origin']);
  assert.deepStrictEqual(f.fetched, ['origin']);
  assert.strictEqual(f.upstream, false);
});

test('two remotes never fetched are both named; nothing unpushed says nothing; no .git reads as none', () => {
  assert.strictEqual(unpushedWords(3, { remotes: ['origin', 'upstream'], fetched: [], upstream: false }), '3 commit(s) on no remote branch (origin, upstream were never fetched)');
  assert.strictEqual(unpushedWords(0, { remotes: [], fetched: [], upstream: false }), '');
  assert.deepStrictEqual(gitRemoteFacts(path.join(os.tmpdir(), 'no-such-folder-here'), 'main'), { remotes: [], fetched: [], upstream: false });
});
