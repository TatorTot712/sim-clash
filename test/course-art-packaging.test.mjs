import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { main as prepareRuntime } from '../tools/course-art/prepare-runtime.mjs';

const require = createRequire(import.meta.url);
const { smokeRuntimeCourseArt } = require('../tools/course-art/packaged-smoke.cjs');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const SOURCE = path.join(REPO, 'courses', 'curated');

function temp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function treeRecords(root) {
  const records = [];
  function walk(directory, prefix = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, relative);
      } else {
        records.push([
          relative,
          crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex'),
        ]);
      }
    }
  }
  walk(root);
  return records;
}

function treeDigest(root) {
  return crypto.createHash('sha256')
    .update(Buffer.from(JSON.stringify(treeRecords(root))))
    .digest('hex');
}

test('development and packaged fixture roots stage byte-identically and pass packaged smoke', async (t) => {
  const parent = temp('ob-course-art-package-roots-');
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const developmentRoot = path.join(parent, 'development', 'course-art');
  const packagedRoot = path.join(parent, 'resources', 'course-art');

  await prepareRuntime(['--source', SOURCE, '--output', developmentRoot]);
  await prepareRuntime(['--source', SOURCE, '--output', packagedRoot]);

  assert.equal(treeDigest(developmentRoot), treeDigest(packagedRoot));
  assert.deepEqual(
    smokeRuntimeCourseArt({ runtimeRoot: developmentRoot }),
    { status: 'valid', packCount: 1 },
  );
  assert.deepEqual(
    smokeRuntimeCourseArt({ runtimeRoot: packagedRoot }),
    { status: 'valid', packCount: 1 },
  );
  const packagedNames = treeRecords(packagedRoot).map(([relative]) => relative);
  assert.equal(packagedNames.some((name) => /references|profile|source/iu.test(name)), false);
});

test('--check stages two isolated trees deterministically without touching its output target', async (t) => {
  const parent = temp('ob-course-art-check-output-');
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const outputRoot = path.join(parent, 'owned-output');
  fs.mkdirSync(outputRoot);
  fs.writeFileSync(path.join(outputRoot, 'sentinel.txt'), 'do not replace');
  const before = treeDigest(outputRoot);

  const result = await prepareRuntime([
    '--check',
    '--source', SOURCE,
    '--output', outputRoot,
  ]);

  assert.equal(result.packCount, 1);
  assert.equal(treeDigest(outputRoot), before);
  assert.equal(fs.readFileSync(path.join(outputRoot, 'sentinel.txt'), 'utf8'), 'do not replace');
});

test('package scripts prepare runtime art and Electron copies only the staged tree', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['prepare:course-art'], 'node tools/course-art/prepare-runtime.mjs');
  assert.equal(pkg.scripts['check:course-art'], 'node tools/course-art/prepare-runtime.mjs --check');
  // v2:release starting from source also bundles the arcade stages; the packaged GAME is built
  // from build/electron-builder.cjs (docs/dev/packaging.md) and ships no real-course art, so
  // pack and dist no longer stage it. The `build` block below is still upstream's.
  assert.equal(pkg.scripts.start, 'npm run prepare:course-art && npm run prepare:arcade-data && electron .');
  assert.equal(pkg.scripts['start:server'], 'npm run prepare:course-art && npm run prepare:arcade-data && node server.js --bundled-arcade');
  // v2:final the stages' sky photos are bundled too: starting from source takes them when it can
  // (--soft: no connection is a warning), a packaged build does not go on without them
  assert.equal(pkg.scripts['prepare:arcade-data'], 'node tools/arcade-holes/bundle.mjs && node tools/arcade-holes/sky-bundle.mjs --soft');
  assert.equal(pkg.scripts['prepare:sky'], 'node tools/arcade-holes/sky-bundle.mjs');
  assert.equal(pkg.scripts.pack, 'npm run prepare:arcade-data && npm run prepare:sky && electron-builder --dir --config build/electron-builder.cjs');
  assert.equal(pkg.scripts.dist, 'npm run prepare:arcade-data && npm run prepare:sky && electron-builder --win --config build/electron-builder.cjs && node tools/release/verify-package.cjs');
  assert.equal(pkg.scripts.prepack, undefined);
  assert.equal(pkg.scripts.predist, undefined);

  assert.deepEqual(pkg.build.extraResources, [{
    from: 'build/course-art',
    to: 'course-art',
    filter: ['**/*'],
  }]);
  assert.ok(pkg.build.files.includes('!lib/schemas/course-art-*.schema.json'));
  assert.ok(pkg.build.files.includes('tools/course-art/packaged-smoke.cjs'));
  assert.equal(pkg.build.files.some((entry) => /^courses(?:\/|$)/u.test(entry)), false);
  assert.equal(pkg.dependencies.ajv, undefined);
  assert.equal(pkg.dependencies.esbuild, undefined);
  assert.ok(pkg.devDependencies.ajv);
  assert.ok(pkg.devDependencies.esbuild);
});

test('packaged main assigns the resources course-art root before loading the server', () => {
  const source = fs.readFileSync(path.join(REPO, 'main.js'), 'utf8');
  const packagedBlock = source.indexOf('if (app.isPackaged)');
  const artAssignment = source.indexOf(
    "process.env.BIRDIE_ART_DIR = path.join(process.resourcesPath, 'course-art')",
  );
  const serverRequire = source.indexOf("require('./server')");
  assert.ok(packagedBlock >= 0);
  assert.ok(artAssignment > packagedBlock);
  assert.ok(serverRequire > artAssignment);
});

test('default preparation regenerates the ignored runtime stage without a Git-visible change', async () => {
  await prepareRuntime([]);
  const status = childProcess.spawnSync(
    'git',
    ['status', '--short', '--untracked-files=all', '--', 'build/course-art'],
    { cwd: REPO, encoding: 'utf8' },
  );
  assert.equal(status.status, 0, status.stderr);
  assert.equal(status.stdout, '');

  const ignored = childProcess.spawnSync(
    'git',
    ['check-ignore', 'build/course-art/index.json'],
    { cwd: REPO, encoding: 'utf8' },
  );
  assert.equal(ignored.status, 0, ignored.stderr);
  assert.match(ignored.stdout, /build\/course-art\/index\.json/u);
  assert.deepEqual(
    smokeRuntimeCourseArt({ runtimeRoot: path.join(REPO, 'build', 'course-art') }),
    { status: 'valid', packCount: 1 },
  );
});

test('v6 the game package: no developer page (the golfer lab included, by rule), no prop model nothing loads, and every prop model on disk is either listed or left out on purpose', async () => {
  const cfg = require('../build/electron-builder.cjs');
  assert.ok(cfg.files.includes('!public/arcade/**/*.html'), 'every page under public/arcade is a developer page');
  for (const gone of ['!public/arcade/demo.html', '!public/arcade/*-demo.html', '!public/_hudmock.html', '!public/_bg.jpg']) assert.ok(!cfg.files.includes(gone), `no longer named one by one: ${gone}`);
  const pages = fs.readdirSync(path.join(REPO, 'public', 'arcade')).filter((f) => f.endsWith('.html'));
  assert.ok(pages.includes('golfer-lab.html') && pages.includes('demo.html'), 'the rule covers the pages there are');
  // the package check holds the same rule
  const verify = fs.readFileSync(path.join(REPO, 'tools', 'release', 'verify-package.cjs'), 'utf8');
  assert.match(verify, /f\.path !== 'public\/index\.html'\) bad\(`a developer page in the archive/);
  // the two models nothing loads are left out (the palm is drawn from palm-a/b/c, the windmill is procedural)
  for (const f of ['palm.glb', 'windmill.glb']) {
    assert.ok(cfg.files.includes(`!public/arcade/props/${f}`), f);
    assert.ok(verify.includes(`'public/arcade/props/${f}'`), `verify-package knows ${f} is left out`);
  }
  const { PROP_PROCEDURAL_KINDS } = await import('../public/render/props.js');
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'public', 'arcade', 'props', 'manifest.json'), 'utf8')).kinds;
  assert.ok(PROP_PROCEDURAL_KINDS.includes('windmill') && !manifest.windmill, 'the windmill is built, never fetched');
  assert.deepEqual(manifest.palm.variants, ['palm-a.glb', 'palm-b.glb', 'palm-c.glb']);
  // rock-arch and volcano are not in the manifest: they are drawn by their kind's own file
  // (props.js PROP_GLB_KINDS) and shipped; they are raw unit-sized models (3.6 and 4.0 MB,
  // centred on their middle) that the manifest's contract (test/arcade-art.test.mjs: base at
  // y = 0, height in metres, under 1.5 MB) would refuse until they are re-fitted
  const listed = new Set(Object.values(manifest).flatMap((m) => [m.file, ...(m.variants || [])]));
  const unlisted = fs.readdirSync(path.join(REPO, 'public', 'arcade', 'props')).filter((f) => f.endsWith('.glb') && !listed.has(f));
  assert.deepEqual(unlisted.sort(), ['palm.glb', 'rock-arch.glb', 'volcano.glb', 'windmill.glb'], 'every other model on disk is in the manifest');
  const { PROP_GLB_KINDS } = await import('../public/render/props.js');
  for (const k of ['rock-arch', 'volcano']) assert.ok(PROP_GLB_KINDS.includes(k), `${k}: loaded by its kind`);
});
