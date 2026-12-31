#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = resolve(root, 'src-tauri/tauri.conf.json');

const run = (command, args) =>
  execFileSync(command, args, { cwd: root, stdio: 'inherit' });

const output = (command, args) =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();

const succeeds = (command, args) => {
  try {
    execFileSync(command, args, { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const fail = (message) => {
  console.error(`Error: ${message}`);
  process.exit(1);
};

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error('Usage: node scripts/release.js <version>');
  console.error('Example: node scripts/release.js 0.2.0');
  process.exit(1);
}

const version = args[0].replace(/^v/, '');
const tag = `v${version}`;

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Error: '${args[0]}' is not a valid semantic version.`);
  process.exit(1);
}

let branch;
try {
  branch = output('git', ['symbolic-ref', '--quiet', '--short', 'HEAD']);
} catch {
  fail('HEAD is detached; check out a branch first.');
}

if (output('git', ['status', '--porcelain'])) {
  fail('working tree is not clean. Commit or stash changes first.');
}

if (succeeds('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) {
  fail(`tag ${tag} already exists locally.`);
}

if (succeeds('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`])) {
  fail(`tag ${tag} already exists on origin.`);
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));
if (config.version === version) {
  fail(`src-tauri/tauri.conf.json is already at version ${version}.`);
}

config.version = version;
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

run('git', ['add', '--', 'src-tauri/tauri.conf.json']);
run('git', ['commit', '-m', `chore(release): ${tag}`]);
run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]);
run('git', ['push', '--atomic', 'origin', branch, `refs/tags/${tag}`]);

console.log(`Released ${tag} from branch ${branch}.`);
