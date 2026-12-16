import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SpawnSyncReturns, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LOADER = pathToFileURL(join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
const LINT = join(__dirname, '..', 'src', 'lint.ts');

let tempDir: string;

/** Run without the variables of the hook these tests may run in */
function run(command: string, args: string[], cwd: string, extra: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(GIT_|HUSKY)/.test(key)) {
      delete env[key];
    }
  }
  return spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...env, ...extra } });
}

function git(cwd: string, ...args: string[]): SpawnSyncReturns<string> {
  const identity = ['-c', 'user.email=test@test.com', '-c', 'user.name=Test', '-c', 'protocol.file.allow=always'];
  return run('git', [...identity, ...args], cwd);
}

function ok(result: SpawnSyncReturns<string>): string {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function lint(args: string[], extra?: NodeJS.ProcessEnv): SpawnSyncReturns<string> {
  return run(process.execPath, ['--import', LOADER, LINT, ...args], tempDir, extra);
}

function writeMessage(name: string, text: string): string {
  const file = join(tempDir, name);
  writeFileSync(file, text, 'utf8');
  return file;
}

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'sr-lint-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('lint', () => {
  describe('message file', () => {
    it('should take the file from the argument before the variables of husky', () => {
      const good = writeMessage('good message', 'fix(core): something\n');
      const bad = writeMessage('bad message', 'something\n');

      assert.equal(lint([good], { HUSKY_GIT_PARAMS: bad }).status, 0);
      const result = lint([bad], { HUSKY_GIT_PARAMS: good });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Incorrect format of commit message/);
    });

    it('should take the file from the variables of husky without the argument', () => {
      const good = writeMessage('good', 'fix: something\n');
      const bad = writeMessage('bad', 'something\n');

      for (const name of ['HUSKY_GIT_PARAMS', 'GIT_PARAMS']) {
        assert.equal(lint([], { [name]: good }).status, 0);
        assert.equal(lint([], { [name]: bad }).status, 1);
      }
    });
  });

  for (const [title, args] of [
    ['with the argument', '"$1"'],
    ['without arguments', ''],
  ]) {
    describe(`commit-msg hook ${title}`, () => {
      let hooks: string;

      /** Commits with a wrong and a right message, both go through the hook */
      function checkCommits(cwd: string): void {
        const bad = git(cwd, '-c', `core.hooksPath=${hooks}`, 'commit', '--allow-empty', '-m', 'something');
        assert.notEqual(bad.status, 0);
        assert.match(bad.stderr, /Incorrect format of commit message/);

        ok(git(cwd, '-c', `core.hooksPath=${hooks}`, 'commit', '--allow-empty', '-m', 'fix: something'));
        assert.equal(ok(git(cwd, 'log', '-1', '--format=%s')), 'fix: something');
      }

      function createRepo(name: string): string {
        const repo = join(tempDir, name);
        mkdirSync(repo);
        ok(git(repo, 'init'));
        ok(git(repo, 'commit', '--allow-empty', '-m', 'chore: init'));
        return repo;
      }

      beforeEach(() => {
        hooks = join(tempDir, 'hooks');
        mkdirSync(hooks);
        const hook = `#!/bin/sh\n"${process.execPath}" --import "${LOADER}" "${LINT}" ${args}\n`;
        writeFileSync(join(hooks, 'commit-msg'), hook, { encoding: 'utf8', mode: 0o755 });
      });

      it('should check commits in a repository', () => {
        checkCommits(createRepo('repo'));
      });

      it('should check commits in a worktree', () => {
        const tree = join(tempDir, 'work tree');
        ok(git(createRepo('main repo'), 'worktree', 'add', '-b', 'next', tree));
        checkCommits(tree);
      });

      it('should check commits in a submodule', () => {
        const repo = createRepo('repo');
        ok(git(repo, 'submodule', 'add', createRepo('library'), 'library'));
        checkCommits(join(repo, 'library'));
      });
    });
  }
});
