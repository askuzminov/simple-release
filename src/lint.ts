#!/usr/bin/env node

import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { rIgnore, rParse, whitelist } from './config';

const { GIT_PARAMS, HUSKY_GIT_PARAMS } = process.env;
const [, , file = GIT_PARAMS ?? HUSKY_GIT_PARAMS ?? ''] = process.argv;

/** Where git keeps the message: in a worktree and in a submodule `.git` is a file, not a directory */
function getGitFile(): string {
  return execFileSync('git', ['rev-parse', '--git-path', 'COMMIT_EDITMSG'], { encoding: 'utf8' }).trim();
}

const commit = readFileSync(resolve(file !== '' ? file : getGitFile()), 'utf8');

const parsed = rParse.exec(commit);
const example = `
- <type>: <description>
- <type>(scope): <description>
- <type>!: <description>
- <type>(scope)!: <description>`;

function error(text: string): never {
  console.error(text);
  console.error(`Schema of message (one of): ${example}`);
  console.error('Current message:');
  console.error(commit);
  process.exit(1);
}

if (!parsed) {
  if (rIgnore.test(commit)) {
    console.warn('Commit message was ignored: ', commit);
    process.exit(0);
  } else {
    error('Incorrect format of commit message');
  }
}

const [, type] = parsed;

if (!type) {
  error('Type required in commit message');
}

if (!whitelist[type]) {
  error(`Type "${type}" should be one of: ${Object.keys(whitelist).join(', ')}`);
}
