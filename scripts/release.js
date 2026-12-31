#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = resolve(root, 'src-tauri/tauri.conf.json');
const packagePath = resolve(root, 'package.json');
const cargoTomlPath = resolve(root, 'src-tauri/Cargo.toml');
const cargoLockPath = resolve(root, 'src-tauri/Cargo.lock');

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

const cargoTomlVersion = (content) => {
  const match = content.match(/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m);
  if (!match) fail('Could not read version from src-tauri/Cargo.toml.');
  return match[1];
};

const updateCargoTomlVersion = (content, version) => {
  const pattern = /^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m;
  if (!pattern.test(content)) {
    fail('Could not find package version in src-tauri/Cargo.toml.');
  }
  return content.replace(pattern, `$1${version}$2`);
};

const cargoLockVersion = (content) => {
  const match = content.match(
    /^name = "signal-cli-hub"\nversion = "([^"]+)"/m,
  );
  if (!match) fail('Could not read version from src-tauri/Cargo.lock.');
  return match[1];
};

const updateCargoLockVersion = (content, version) => {
  const pattern = /^name = "signal-cli-hub"\nversion = "[^"]+"/m;
  if (!pattern.test(content)) {
    fail('Could not find signal-cli-hub in src-tauri/Cargo.lock.');
  }
  return content.replace(
    pattern,
    `name = "signal-cli-hub"\nversion = "${version}"`,
  );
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

const configText = readFileSync(configPath, 'utf8');
const config = JSON.parse(configText);
const packageText = readFileSync(packagePath, 'utf8');
const packageJson = JSON.parse(packageText);
const cargoTomlText = readFileSync(cargoTomlPath, 'utf8');
const cargoLockText = readFileSync(cargoLockPath, 'utf8');

const versions = {
  'src-tauri/tauri.conf.json': config.version,
  'package.json': packageJson.version,
  'src-tauri/Cargo.toml': cargoTomlVersion(cargoTomlText),
  'src-tauri/Cargo.lock': cargoLockVersion(cargoLockText),
};
const uniqueVersions = new Set(Object.values(versions));
if (uniqueVersions.size !== 1) {
  fail(
    `version files are out of sync: ${Object.entries(versions)
      .map(([file, value]) => `${file}=${value}`)
      .join(', ')}`,
  );
}

if (config.version === version) {
  fail(`src-tauri/tauri.conf.json is already at version ${version}.`);
}

config.version = version;
packageJson.version = version;
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
writeFileSync(cargoTomlPath, updateCargoTomlVersion(cargoTomlText, version));
writeFileSync(cargoLockPath, updateCargoLockVersion(cargoLockText, version));

run('git', [
  'add',
  '--',
  'src-tauri/tauri.conf.json',
  'package.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
]);
run('git', ['commit', '-m', `chore(release): ${tag}`]);
run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]);
run('git', ['push', '--atomic', 'origin', branch, `refs/tags/${tag}`]);

console.log(`Released ${tag} from branch ${branch}.`);
