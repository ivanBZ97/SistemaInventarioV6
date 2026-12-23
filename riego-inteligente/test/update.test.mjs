import test from 'node:test';
import assert from 'node:assert/strict';
import { EDITIONS, unseenEditions } from '../src/app/core/changelog.ts';
import { parseRelease, updateAvailable, versionName } from '../src/app/core/update.ts';

const sha = (c) => c.repeat(40);

test('lee el commit y el número de build del release', () => {
  const r = parseRelease({
    name: 'Riego Inteligente · build 23',
    body: `build 23 · ${sha('a')}`,
    target_commitish: sha('a'),
    published_at: '2026-10-27T01:00:00Z',
  });
  assert.deepEqual(r, { sha: sha('a'), run: 23, publishedAt: '2026-10-27T01:00:00Z' });
  // releases anteriores: solo "APK debug compilado desde <sha>"
  assert.deepEqual(parseRelease({ body: `APK debug compilado desde ${sha('b')}`, target_commitish: sha('b') }), {
    sha: sha('b'),
    run: null,
    publishedAt: null,
  });
  assert.equal(parseRelease(null), null);
  assert.equal(parseRelease({}), null);
});

test('avisa solo si el publicado es más nuevo que este APK', () => {
  const build = { sha: sha('a'), run: 22 };
  assert.equal(updateAvailable({ sha: sha('b'), run: 23, publishedAt: null }, build), true);
  assert.equal(updateAvailable({ sha: sha('a'), run: 22, publishedAt: null }, build), false); // es este mismo
  assert.equal(updateAvailable({ sha: sha('c'), run: 21, publishedAt: null }, build), false); // más viejo
  assert.equal(updateAvailable({ sha: sha('b'), run: null, publishedAt: null }, build), false); // formato antiguo: más viejo
  assert.equal(updateAvailable({ sha: sha('b'), run: 30, publishedAt: null }, { sha: 'dev', run: 0 }), false); // desarrollo
  assert.equal(updateAvailable(null, build), false);
});

test('la huella del APK publicado: solo la del archivo que se baja y solo si es un sha256', () => {
  const hash = '0f'.repeat(32);
  const of = (assets) => parseRelease({ body: `build 57 · ${sha('a')}`, assets }).sha256;
  assert.equal(
    of([
      { name: 'otro.apk', digest: `sha256:${sha('b')}` },
      { name: 'riego-inteligente.apk', digest: `sha256:${hash}` },
    ]),
    hash,
  );
  assert.equal(of([{ name: 'riego-inteligente.apk', digest: null }]), undefined);
  assert.equal(of([{ name: 'riego-inteligente.apk', digest: 'md5:123' }]), undefined);
  assert.equal(of(undefined), undefined);
  assert.equal(versionName(57), 'Versión 1.0.57');
  assert.equal(versionName(0), 'Versión de desarrollo');
});

test('novedades: la primera vez solo la última; después, las que falten', () => {
  const ids = EDITIONS.map((e) => e.id);
  assert.deepEqual(
    ids,
    ids.map((_, i) => ids.length - i),
    'correlativas, la más nueva primero',
  );
  assert.deepEqual(
    unseenEditions(null).map((e) => e.id),
    [ids[0]],
  );
  assert.deepEqual(
    unseenEditions(ids[0] - 2).map((e) => e.id),
    [ids[0], ids[0] - 1],
  );
  assert.deepEqual(unseenEditions(ids[0]), []);
});
