#!/usr/bin/env node
import { createHash, createPublicKey, verify } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const expected = [
  'Tipo-Notes-Local-macOS.zip',
  'Tipo-Notes-Local-Windows-x64.zip',
  'Tipo-Notes-Local-Linux-x64.tar.gz',
  'mac-update.json',
];
const fail = (message) => { throw new Error(message); };

async function regularFile(path) {
  let info;
  try { info = await lstat(path); } catch { fail(`Missing file: ${basename(path)}`); }
  if (!info.isFile()) fail(`Not a regular file: ${basename(path)}`);
  return readFile(path);
}

function sourceValue(text, pattern, label) {
  const match = text.match(pattern);
  if (!match) fail(`Could not read ${label} from source`);
  return match[1];
}

async function main() {
  if (process.argv.length !== 3) fail('Usage: node tools/verify-release.mjs RELEASE_DIRECTORY');
  const dir = resolve(process.argv[2]);

  const sumsText = (await regularFile(join(dir, 'SHA256SUMS.txt'))).toString('utf8');
  const lines = sumsText.trimEnd().split('\n');
  if (lines.length !== expected.length) fail('SHA256SUMS.txt must list the three packages and mac-update.json');
  const sums = new Map();
  for (const line of lines) {
    const match = line.match(/^([a-fA-F0-9]{64})  ([^/\\\0]+)$/);
    if (!match) fail('Invalid checksum line or path in SHA256SUMS.txt');
    const [, digest, name] = match;
    if (!expected.includes(name)) fail(`Unexpected checksum entry: ${name}`);
    if (sums.has(name)) fail(`Duplicate checksum entry: ${name}`);
    sums.set(name, digest.toLowerCase());
  }
  for (const name of expected) {
    const bytes = await regularFile(join(dir, name));
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== sums.get(name)) fail(`Checksum mismatch: ${name}`);
  }

  const manifestBytes = await regularFile(join(dir, 'mac-update.json'));
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { fail('mac-update.json is not valid JSON'); }
  const fields = ['version', 'build', 'size', 'sha256', 'signature'];
  if (!manifest || Array.isArray(manifest) || typeof manifest !== 'object' ||
      Object.keys(manifest).length !== fields.length || fields.some((key) => !Object.hasOwn(manifest, key))) {
    fail('mac-update.json must contain exactly version, build, size, sha256 and signature');
  }
  if (typeof manifest.version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.version)) {
    fail('Invalid manifest version');
  }
  if (!Number.isSafeInteger(manifest.build) || manifest.build <= 0) fail('Invalid manifest build');
  if (!Number.isSafeInteger(manifest.size) || manifest.size <= 0 || manifest.size > 32 * 1024 * 1024) fail('Invalid manifest size');
  if (typeof manifest.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.sha256)) fail('Invalid manifest SHA-256');
  if (typeof manifest.signature !== 'string' || !/^(?:[A-Za-z0-9+/]{4}){21}[A-Za-z0-9+/]{2}==$/.test(manifest.signature)) {
    fail('Invalid Ed25519 signature encoding');
  }

  const macPath = join(dir, expected[0]);
  const mac = await regularFile(macPath);
  if (manifest.size !== mac.length) fail('Manifest size does not match the macOS package');
  if (manifest.sha256 !== createHash('sha256').update(mac).digest('hex')) fail('Manifest SHA-256 does not match the macOS package');

  const plist = (await regularFile(join(root, 'mac/Info.plist'))).toString('utf8');
  const plistVersion = sourceValue(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/, 'app version');
  const plistBuild = sourceValue(plist, /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/, 'app build');
  const bundleID = sourceValue(plist, /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/, 'bundle identifier');
  const goSource = (await regularFile(join(root, 'server.go'))).toString('utf8');
  const sourceVersion = sourceValue(goSource, /^const version = "([^"]+)"/m, 'server version');
  if (manifest.version !== plistVersion || manifest.version !== sourceVersion) fail('Manifest version does not match macOS and server source versions');
  if (String(manifest.build) !== plistBuild) fail('Manifest build does not match macOS source build');
  if (bundleID !== 'org.tipolab.notes.local') fail('Unexpected macOS bundle identifier');

  const keyText = (await regularFile(join(root, 'mac/UpdatePublicKey.txt'))).toString('utf8').trim();
  const rawKey = Buffer.from(keyText, 'base64');
  if (rawKey.length !== 32 || rawKey.toString('base64') !== keyText) fail('Invalid source Ed25519 public key');
  const publicKey = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: rawKey.toString('base64url') },
    format: 'jwk',
  });
  const message = Buffer.from(`org.tipolab.notes.local\n${manifest.version}\n${manifest.build}\n${manifest.size}\n${manifest.sha256}\n`, 'utf8');
  if (!verify(null, message, publicKey, Buffer.from(manifest.signature, 'base64'))) fail('Manifest Ed25519 signature is invalid');

  console.log(`Verified three packages and mac-update.json for ${manifest.version} (${manifest.build}).`);
}

main().catch((error) => {
  console.error(`Release verification failed: ${error.message}`);
  process.exitCode = 1;
});
