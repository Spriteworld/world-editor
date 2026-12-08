#!/usr/bin/env node
// Fetch a portable Python (python-build-standalone, "install_only_stripped") for the desktop
// app to run the map pipeline (worlds/_mapbuild/update_maps.py) with, and install its packages into it.
//
//   node scripts/fetch-python.mjs [--target <triple>] [--out <dir>] [--python 3.12]
//                                 [--release <tag>] [--requirements <file>]... [--if-missing]
//
// --target        Rust target triple (default: this machine's). x86_64-pc-windows-msvc for the
//                 Windows exe.
// --out           Folder to create; it becomes `python/` next to worldeditor(.exe), where the app
//                 looks for it. Default: src-tauri/target/<target or release>/release/python.
// --requirements  pip requirements to install. Default: worlds/_mapbuild/requirements.txt
//                 (the map pipeline's: Pillow).
// --if-missing    Do nothing when --out already has an interpreter.
//
// See docs/master-maps.md.

import { existsSync, mkdirSync, mkdtempSync, rmSync, renameSync, writeFileSync, createWriteStream } from 'fs';
import { resolve, join, dirname } from 'path';
import { tmpdir } from 'os';
import { execFileSync } from 'child_process';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

const ROOT = resolve(import.meta.dirname, '..');
const WORLDS = process.env.WORLDS_DIR || resolve(ROOT, 'worlds');
const REPO = 'astral-sh/python-build-standalone';

function hostTarget() {
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch];
  if (!arch) throw new Error(`No python-build-standalone build for ${process.arch}`);
  if (process.platform === 'win32') return `${arch}-pc-windows-msvc`;
  if (process.platform === 'darwin') return `${arch}-apple-darwin`;
  return `${arch}-unknown-linux-gnu`;
}

function parseArgs(argv) {
  const opts = { requirements: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--target') opts.target = val();
    else if (a === '--out') opts.out = resolve(val());
    else if (a === '--python') opts.python = val();
    else if (a === '--release') opts.release = val();
    else if (a === '--requirements') opts.requirements.push(resolve(val()));
    else if (a === '--if-missing') opts.ifMissing = true;
    else throw new Error(`Unknown option ${a}`);
  }
  opts.target ??= hostTarget();
  opts.python ??= '3.12';
  const targetDir = opts.target === hostTarget() ? 'release' : `${opts.target}/release`;
  opts.out ??= resolve(ROOT, 'src-tauri/target', targetDir, 'python');
  if (!opts.requirements.length) opts.requirements = [join(WORLDS, '_mapbuild', 'requirements.txt')].filter(existsSync);
  return opts;
}

const isWindows = target => target.includes('windows');
const interpreter = (dir, target) => (isWindows(target) ? join(dir, 'python.exe') : join(dir, 'bin', 'python3'));

async function githubJson(url) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'worldeditor-fetch-python' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function findAsset({ release, python, target }) {
  const rel = await githubJson(`https://api.github.com/repos/${REPO}/releases/${release ? `tags/${release}` : 'latest'}`);
  const re = new RegExp(`^cpython-${python.replace('.', '\\.')}\\.\\d+\\+\\d+-${target}-install_only_stripped\\.tar\\.gz$`);
  const asset = rel.assets.find(a => re.test(a.name));
  if (!asset) throw new Error(`Release ${rel.tag_name} has no Python ${python} install_only_stripped build for ${target}`);
  return asset;
}

/** site-packages inside a python-build-standalone tree. */
function sitePackages(dir, target, python) {
  return isWindows(target) ? join(dir, 'Lib', 'site-packages') : join(dir, 'lib', `python${python}`, 'site-packages');
}

/** pip --platform tag for installing wheels for another machine. */
function pipPlatform(target) {
  if (target === 'x86_64-pc-windows-msvc') return ['win_amd64'];
  if (target === 'aarch64-pc-windows-msvc') return ['win_arm64'];
  if (target === 'x86_64-unknown-linux-gnu') return ['manylinux2014_x86_64', 'manylinux_2_17_x86_64'];
  if (target === 'aarch64-unknown-linux-gnu') return ['manylinux2014_aarch64', 'manylinux_2_17_aarch64'];
  if (target.endsWith('apple-darwin')) return [target.startsWith('aarch64') ? 'macosx_11_0_arm64' : 'macosx_10_12_x86_64'];
  throw new Error(`No pip platform tag for ${target}`);
}

function installRequirements(opts) {
  if (!opts.requirements.length) {
    console.log(`No ${join(WORLDS, '_mapbuild', 'requirements.txt')}: no packages installed.`);
    return;
  }
  const reqArgs = opts.requirements.flatMap(r => ['-r', r]);
  console.log(`Installing packages from ${opts.requirements.join(', ')}`);
  if (opts.target === hostTarget()) {
    // The runtime runs here: let its own pip resolve everything.
    execFileSync(interpreter(opts.out, opts.target), ['-m', 'pip', 'install', '--disable-pip-version-check', ...reqArgs], { stdio: 'inherit' });
    return;
  }
  // Another platform: this machine's pip fetches that platform's wheels (binary only).
  const hostPython = process.platform === 'win32' ? 'python' : 'python3';
  execFileSync(hostPython, [
    '-m', 'pip', 'install', '--disable-pip-version-check', '--only-binary=:all:', '--implementation', 'cp',
    '--python-version', opts.python, ...pipPlatform(opts.target).flatMap(p => ['--platform', p]),
    '--target', sitePackages(opts.out, opts.target, opts.python), ...reqArgs,
  ], { stdio: 'inherit' });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.ifMissing && existsSync(interpreter(opts.out, opts.target))) {
    console.log(`Python already at ${opts.out}`);
    return;
  }
  const asset = await findAsset(opts);
  console.log(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB)`);
  const tmp = mkdtempSync(join(tmpdir(), 'worldeditor-python-'));
  try {
    const archive = join(tmp, asset.name);
    const res = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'worldeditor-fetch-python' } });
    if (!res.ok) throw new Error(`${asset.browser_download_url}: HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));
    const extracted = join(tmp, 'x');
    mkdirSync(extracted);
    // tar ships with Windows 10+, macOS and Linux.
    execFileSync('tar', ['-xzf', archive, '-C', extracted], { stdio: 'inherit' });
    rmSync(opts.out, { recursive: true, force: true });
    mkdirSync(dirname(opts.out), { recursive: true });
    renameSync(join(extracted, 'python'), opts.out);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  installRequirements(opts);
  writeFileSync(join(opts.out, 'WORLDEDITOR.txt'),
    `${asset.name}\nFetched by worldeditor/scripts/fetch-python.mjs to run worlds/_mapbuild/update_maps.py.\n` +
    `Requirements: ${opts.requirements.join(', ') || 'none'}\n`);
  console.log(`Python ready: ${interpreter(opts.out, opts.target)}`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
