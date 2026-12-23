import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8'));

const PATCHED_TAR = '8.1.12';
const EXPECTED_INTEGRITY = 'sha512-4XjYPYgLAbjmPxcXv/3CNUO3aNJ17yVhYGbGLlI7ZUnT9BU8Jy24Vs1+6IhLzx3DGPdTom1SNkuvvXblX4CH2w==';

function assertPatchedTarClosure(packageJson, packageLock) {
  assert.equal(packageJson.overrides?.tar, PATCHED_TAR,
    'manifest must explicitly override transitive tar with the approved patched version');
  assert.equal(packageLock.lockfileVersion, 3);
  const tarEntries = Object.entries(packageLock.packages ?? {}).filter(([path]) =>
    path === 'node_modules/tar' || path.endsWith('/node_modules/tar'));
  assert.ok(tarEntries.length > 0, 'must find the production tar dependency');

  for (const [path, dependency] of tarEntries) {
    assert.equal(dependency.version, PATCHED_TAR, `${path}: vulnerable or unreviewed tar version`);
    assert.equal(dependency.resolved,
      `https://registry.npmjs.org/tar/-/tar-${PATCHED_TAR}.tgz`,
      `${path}: package must resolve to the reviewed npm registry tarball`);
    assert.equal(dependency.integrity, EXPECTED_INTEGRITY,
      `${path}: integrity must equal the registry-published, reviewed SHA-512 digest`);
  }
  assert.equal(packageLock.packages['node_modules/node-gyp']?.dependencies?.tar, '^7.5.4',
    'review the transitive dependency authority again if node-gyp changes');
}

test('production tar lock and override use approved patched version and tarball digest', () => {
  assertPatchedTarClosure(manifest, lock);
});

test('reject a manifest override downgrade or removal', () => {
  for (const override of ['7.5.22', undefined]) {
    const altered = structuredClone(manifest);
    if (override) altered.overrides.tar = override;
    else delete altered.overrides.tar;
    assert.throws(() => assertPatchedTarClosure(altered, lock), /override|patched version/);
  }
});

test('reject a vulnerable nested tar copy even when the root package is patched', () => {
  const altered = structuredClone(lock);
  altered.packages['node_modules/sample/node_modules/tar'] = {
    ...altered.packages['node_modules/tar'], version: '7.5.22',
  };
  assert.throws(() => assertPatchedTarClosure(manifest, altered), /vulnerable or unreviewed/);
});

test('reject altered tarball location or digest', () => {
  const badUrl = structuredClone(lock);
  badUrl.packages['node_modules/tar'].resolved = 'https://example.invalid/tar.tgz';
  assert.throws(() => assertPatchedTarClosure(manifest, badUrl), /registry tarball/);

  const badDigest = structuredClone(lock);
  badDigest.packages['node_modules/tar'].integrity = 'sha512-AAAA';
  assert.throws(() => assertPatchedTarClosure(manifest, badDigest), /registry-published/);
});