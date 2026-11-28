'use strict';
// v2:connect The launch-monitor catalogue (lib/launch-monitors.json) and the document
// generated from it (docs/launch-monitors.md).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const lm = require('../lib/launch-monitors');

const { CATALOGUE } = lm;
const ROOT = path.join(__dirname, '..');

test('the catalogue is sound: every entry has a tier, steps, sources, and says how it connects', () => {
  assert.deepEqual(lm.problems(), []);
  assert.ok(CATALOGUE.devices.length >= 25, 'the launch monitors a sim owner is likely to have');
  for (const d of CATALOGUE.devices) {
    assert.ok(lm.TIER_IDS.includes(d.tier), `${d.id}: tier`);
    assert.ok(d.steps.length >= 1 && d.steps.every((s) => s.length <= lm.STEP_MAX), `${d.id}: steps short enough to read from the mat`);
    assert.ok(d.sources.length >= 1, `${d.id}: at least one source`);
  }
});

test('ids are unique, and never one of the reserved choices', () => {
  const ids = CATALOGUE.devices.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes('none') && !ids.includes('other'));
  assert.equal(lm.choice('none').route, 'none');
  assert.equal(lm.choice('other').route, 'open-connect');
  assert.equal(lm.choice('no-such-thing'), null);
});

test('nothing untested is presented as tested', () => {
  const tested = CATALOGUE.devices.filter((d) => d.tier === 'tested').map((d) => d.id);
  assert.deepEqual(tested, ['foresight-gcquad'], 'one rig has been hit with: the developer\'s GCQuad, through the bridge');
  for (const d of CATALOGUE.devices.filter((x) => x.tier === 'expected' || x.tier === 'community')) {
    assert.ok(d.notes.some((n) => /untested|not tested/i.test(n)), `${d.id} says it is untested`);
    assert.ok(d.connector && /^https:\/\//.test(d.connector.url), `${d.id} names and links its connector`);
    assert.ok(d.sources.some((s) => s.confirmed), `${d.id} rests on at least one confirmed source`);
  }
  for (const d of CATALOGUE.devices.filter((x) => x.tier === 'unsupported')) assert.ok(d.why.length > 40, `${d.id} says why`);
});

test('the problems check catches a broken entry', () => {
  const bad = JSON.parse(JSON.stringify(CATALOGUE));
  bad.devices[1].id = bad.devices[0].id;                        // a duplicate id
  bad.devices[2].sources = [];                                  // no source
  bad.devices[3].steps = ['x'.repeat(lm.STEP_MAX + 1)];         // a step too long to read
  bad.devices[4].tier = 'probably';                             // not a tier
  const found = lm.problems(bad).join('\n');
  assert.match(found, /used twice/);
  assert.match(found, /no source/);
  assert.match(found, /a step longer/);
  assert.match(found, /unknown tier/);
});

test('this PC\'s addresses: home networks first, never loopback or link-local', () => {
  const list = lm.lanAddresses({
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.48.1', internal: false }],
    Ethernet: [{ family: 'IPv6', address: 'fe80::1', internal: false }, { family: 'IPv4', address: '10.0.0.12', internal: false }],
    'Wi-Fi': [{ family: 4, address: '192.168.1.40', internal: false }],
    Odd: [{ family: 'IPv4', address: '169.254.10.10', internal: false }],
  });
  assert.deepEqual(list.map((a) => a.address), ['192.168.1.40', '10.0.0.12', '172.20.48.1']);
  assert.equal(lm.addressFor({ address: 'lan' }, list), '192.168.1.40');
  assert.equal(lm.addressFor({ address: 'local' }, list), '127.0.0.1');
  assert.equal(lm.addressFor({ address: 'lan' }, []), '127.0.0.1', 'no network: nothing better to offer');
  assert.equal(lm.fill('{address}:{port}', { address: '10.0.0.12', port: 921 }), '10.0.0.12:921');
});

test('what the page is served carries this server\'s port and addresses', () => {
  const out = lm.forClient({ port: 9968, addresses: [{ address: '192.168.1.40', name: 'Wi-Fi', private: true }] });
  assert.equal(out.port, 9968);
  assert.equal(out.defaultPort, 921);
  assert.equal(out.lanAddress, '192.168.1.40');
  assert.equal(out.devices.length, CATALOGUE.devices.length);
  assert.ok(out.generic.steps.length >= 3);
});

test('docs/launch-monitors.md is in sync with the catalogue', async () => {
  const { render, DOC_FILE } = await import(pathToFileURL(path.join(ROOT, 'tools', 'arcade-dev', 'launch-monitors-doc.mjs')).href);
  const want = render(CATALOGUE);
  const have = fs.existsSync(DOC_FILE) ? fs.readFileSync(DOC_FILE, 'utf8').replace(/\r\n/g, '\n') : '';
  assert.ok(have === want, 'docs/launch-monitors.md is stale: run  node tools/arcade-dev/launch-monitors-doc.mjs --write');
  assert.match(want, /## Direct connections: roadmap/);
  for (const d of CATALOGUE.devices) assert.ok(want.includes(`\`${d.id}\``), `${d.id} is in the document`);
});

// ---- v4:nova the 'nova' route: a launch monitor the game connects to by itself

test('the OpenLaunch NOVA: the game connects to it by itself, and every surface says it is untested', async () => {
  assert.deepEqual(lm.ROUTES, ['open-connect', 'foresight-bridge', 'nova', 'none']);
  assert.ok(lm.GUIDE_WANTS.includes('found'));
  const d = lm.device('openlaunch-nova');
  assert.equal(d.tier, 'expected', 'the maker\'s published interface is followed; no ball has been hit: not "tested"');
  assert.equal(d.route, 'nova');
  assert.equal(d.address, null, 'nothing to point at this PC');
  assert.deepEqual(d.settings, [], 'and nothing to type into a connector');
  assert.equal(d.why, undefined);
  assert.equal(d.steps.length, 3, 'on and on the network, the game finds it, hit a test ball');
  assert.match(d.steps[0], /same network/i);
  assert.match(d.steps[1], /finds it by itself/i);
  assert.match(d.steps[2], /test ball/i);
  assert.match(d.notes[0], /^Untested on a real NOVA/, 'the first note, the one the wizard shows');
  assert.match(d.notes.join(' '), /type the NOVA's address/i);
  assert.match(d.notes.join(' '), /Windows Firewall/);
  assert.match(d.guide.warning, /untested on a real NOVA/i);
  assert.deepEqual(d.guide.checks, [{ step: 0, want: 'found' }, { step: 1, want: 'connected' }]);
  assert.ok(d.sources.some((s) => s.confirmed && s.url === 'https://github.com/OpenLaunchLabs/nova-developer-guide'), 'the developer guide is still its source');
  assert.deepEqual(lm.choice('openlaunch-nova'), { id: 'openlaunch-nova', name: 'NOVA', brand: 'OpenLaunch', tier: 'expected', route: 'nova', address: null });
  assert.deepEqual(CATALOGUE.devices.filter((x) => x.route === 'nova').map((x) => x.id), ['openlaunch-nova'], 'the only one');
  // the other Nova is another maker's, and still says so
  const opti = lm.device('optishot');
  assert.equal(opti.tier, 'unsupported');
  assert.match(opti.why, /The Nova on GSPro's list is OpenLaunch's, a different product/);
  // the roadmap does not call it done
  const road = CATALOGUE.roadmap.items.find((x) => /NOVA/.test(x.family));
  assert.match(road.approach, /not yet tested on a real unit/);
  assert.match(road.what, /never against a real NOVA/);
  const { render } = await import(pathToFileURL(path.join(ROOT, 'tools', 'arcade-dev', 'launch-monitors-doc.mjs')).href);
  const doc = render(CATALOGUE);
  assert.match(doc, /## The OpenLaunch NOVA: a direct connection\n\n\*\*Untested on a real NOVA\.\*\*/);
  assert.match(doc, /Expected to work \(9\)/);
  assert.match(doc, /Not supported yet \(6\)/);   // GolfJoy has a way in through Rela
});

test('the problems check knows the nova route', () => {
  const index = CATALOGUE.devices.findIndex((d) => d.id === 'openlaunch-nova');
  const broken = (change) => {
    const cat = JSON.parse(JSON.stringify(CATALOGUE));
    change(cat.devices[index], cat);
    return lm.problems(cat).join('\n');
  };
  assert.equal(broken(() => {}), '', 'as it stands it is sound');
  assert.match(broken((d) => { d.route = 'direct'; }), /openlaunch-nova: unknown route direct/);
  assert.match(broken((d) => { d.settings = [{ label: 'IP address', value: '{address}' }]; }), /connects to it by itself, but it lists an address or settings/);
  assert.match(broken((d) => { d.address = 'lan'; }), /connects to it by itself, but it lists an address or settings/);
  assert.match(broken((d) => { d.notes = ['Works great.']; }), /it is not tested, and its notes do not say so/);
  assert.match(broken((d) => { d.connector = null; }), /no connector with a name and a link/);
  assert.match(broken((d) => { d.tier = 'unsupported'; d.why = 'x'; }), /not supported, but it has a route/);
  assert.match(broken((d) => { d.route = 'none'; }), /supported, but it has no route/);
  assert.match(broken((d) => { d.guide.checks[0].step = 7; }), /a guide check for a step that does not exist/);
  assert.match(broken((d) => { d.guide.checks[0].want = 'discovered'; }), /unknown want: discovered/);
  // 'found' is only for a device the game looks for; a program check still needs its program
  assert.match(broken((d, cat) => { cat.devices.find((x) => x.id === 'protee-vx').guide.checks[0] = { step: 0, want: 'found' }; }), /protee-vx: a guide check for a device the game does not look for/);
  assert.match(broken((d) => { d.guide.checks[0] = { step: 0, want: 'running' }; }), /a guide check without a program name/);
});

test('v6: the catalogue agrees with itself: the roadmap, Rela\'s device list, the game\'s port, and no developer settings in a player\'s steps', () => {
  const dev = (id) => CATALOGUE.devices.find((d) => d.id === id);
  // SkyTrak: the device entry puts Rela first; the roadmap says so too, and no longer that the only way is a plug-in
  const sky = CATALOGUE.roadmap.items.find((x) => /SkyTrak/.test(x.family));
  assert.equal(dev('skytrak').connector.name, 'Rela');
  assert.match(sky.approach, /Rela/);
  assert.doesNotMatch(sky.what, /only route/i);
  // Rela's documentation names the FlightScope Xi/X2: neither sits in an entry with no way in
  const relaSays = CATALOGUE.devices.flatMap((d) => d.sources).find((s) => /rela\/faq/.test(s.url)).note;
  assert.match(relaSays, /FlightScope Xi\/X2/);
  for (const d of CATALOGUE.devices.filter((x) => x.tier === 'unsupported')) {
    for (const m of ['X2', 'Xi']) assert.ok(!d.models.includes(m), `${d.id}: Rela names the ${m}, so it is not "no way to connect"`);
  }
  const x2 = dev('flightscope-x2');
  assert.equal(x2.tier, 'community');
  assert.equal(x2.connector.name, 'Rela');
  assert.ok(x2.notes.some((n) => /^Untested here/.test(n)), 'untested stays untested');
  assert.ok(dev('flightscope-mevo-plus').models.includes('Xi'));
  // Rela as another connector names the game's port as {port}, like every setting does
  const relaAlts = CATALOGUE.devices.flatMap((d) => (d.alternatives || []).filter((a) => a.name === 'Rela'));
  assert.ok(relaAlts.length >= 5);
  for (const a of relaAlts) { assert.match(a.note, /port \{port\}/); assert.doesNotMatch(a.note, /\b921\b/); }
  assert.match(lm.fill(relaAlts[0].note, { address: '127.0.0.1', port: 9210 }), /port 9210/);
  // nothing a player reads in the steps or types from the settings is an environment variable
  for (const d of CATALOGUE.devices) {
    for (const s of d.steps) assert.doesNotMatch(s, /environment variable|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|set [A-Z_]+=/, `${d.id}: "${s}"`);
    for (const s of d.settings || []) assert.doesNotMatch(s.label, /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/, `${d.id}: a setting named like an environment variable: ${s.label}`);
  }
  // and the shape check knows a placeholder it cannot fill in an alternative's note
  const cat = JSON.parse(JSON.stringify(CATALOGUE));
  cat.devices.find((d) => d.id === 'garmin-r10').alternatives.find((a) => a.name === 'Rela').note = 'port {porrt}';
  assert.ok(lm.problems(cat).some((p) => /garmin-r10: an alternative with an unknown placeholder/.test(p)));
});
