#!/usr/bin/env node
// v2:connect docs/launch-monitors.md is generated from lib/launch-monitors.json, so the game,
// the README, the website and the documentation never disagree about a launch monitor.
//
//   node tools/arcade-dev/launch-monitors-doc.mjs --write    write docs/launch-monitors.md
//   node tools/arcade-dev/launch-monitors-doc.mjs --check    exit 1 when the file is stale
//   node tools/arcade-dev/launch-monitors-doc.mjs            print it
//
// test/launch-monitors.test.js runs the same check, so a change to the catalogue without
// --write fails the tests.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DOC_FILE = path.join(ROOT, 'docs', 'launch-monitors.md');

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const link = (text, url) => (/^https:/.test(url) ? `[${text}](${url})` : `\`${url}\``);
const source = (s) => `${/^https:/.test(s.url) ? `<${s.url}>` : `\`${s.url}\``}: ${s.note}${s.confirmed ? '' : ' *(a report, not confirmed)*'}`;
const fullName = (brand, name) => (String(name).toLowerCase().startsWith(String(brand).toLowerCase()) ? name : `${brand} ${name}`);
const fill = (text, port) => String(text).replace(/\{address\}/g, 'ADDRESS').replace(/\{port\}/g, String(port));

function deviceSection(d, cat) {
  const brand = cat.brands.find((b) => b.id === d.brand);
  const tier = cat.tiers.find((t) => t.id === d.tier);
  const out = [];
  out.push(`### ${fullName(brand ? brand.name : d.brand, d.name)}`, '');
  out.push(`**${tier.name}.** Models: ${d.models.join(', ')}. Catalogue id: \`${d.id}\`.`, '');
  if (d.tier === 'unsupported') {
    out.push(d.why, '');
  } else {
    // v4:nova a device the game connects to by itself has no connector program
    if (d.route === 'nova') out.push(`No connector program. Comes in through: ${link(d.connector.name, d.connector.url)} (${d.connector.license}).`, '');
    else out.push(`Connector: ${link(d.connector.name, d.connector.url)} (${d.connector.license}).`, '');
    if ((d.needs || []).length) out.push('You need:', '', ...d.needs.map((n) => `- ${n}`), '');
    out.push('Steps:', '', ...d.steps.map((s, i) => `${i + 1}. ${s}`), '');
    if ((d.settings || []).length) {
      const which = d.address === 'lan' ? 'ADDRESS is this PC\'s network address (the wizard shows it)' : 'ADDRESS is `127.0.0.1` (the connector runs on this PC)';
      out.push(`Settings to enter (${which}):`, '', '| Setting | Value |', '| --- | --- |', ...d.settings.map((s) => `| ${cell(s.label)} | \`${cell(fill(s.value, cat.port))}\` |`), '');
    }
    if ((d.alternatives || []).length) out.push('Other connectors:', '', ...d.alternatives.map((a) => `- ${link(a.name, a.url)} (${a.license}). ${fill(a.note || '', cat.port)}`.trim()), '');
  }
  if ((d.notes || []).length) out.push('Notes:', '', ...d.notes.map((n) => `- ${n}`), '');
  out.push('Sources:', '', ...d.sources.map((s) => `- ${source(s)}`), '');
  return out;
}

/** The whole document, from the catalogue (lib/launch-monitors.json as loaded). */
export function render(cat) {
  const L = [];
  const brandName = (id) => (cat.brands.find((b) => b.id === id) || { name: id }).name;
  L.push('# Launch monitors', '');
  L.push('<!-- GENERATED from lib/launch-monitors.json by tools/arcade-dev/launch-monitors-doc.mjs. Do not edit by hand:',
    '     change the catalogue (or the generator) and run  node tools/arcade-dev/launch-monitors-doc.mjs --write  -->', '');
  L.push(`Catalogue version ${cat.version}, checked ${cat.updated}.`, '');
  L.push('## In short', '');
  L.push(`The game listens on TCP port ${cat.port} and speaks GSPro Open Connect v1: it plays the part GSPro's "Open API" plays. A launch monitor's connector that sends shots to GSPro's Open API can send them to the game instead, when GSPro is closed. Foresight GC units do not speak Open Connect; they come in through the game's built-in Foresight bridge (\`docs/foresight-bridge.md\`).`, '');
  L.push('One thing decides most of this list. GSPro reaches most launch monitors through connections built into its own connector program (Uneekor, FlightScope, Garmin, Rapsodo, Full Swing, Square, ProTee and others each have their own mode there). Those do **not** use the Open API, and cannot be pointed at another program. Only three kinds of connector can feed this game: a maker\'s own Open API client, an open-source launch monitor\'s own, and community connectors.', '');
  L.push('One launch monitor needs no connector at all: the OpenLaunch NOVA. Its maker publishes a local interface, so the game finds the NOVA on the network and connects to it (see "The OpenLaunch NOVA: a direct connection" below). That is written from the maker\'s developer guide and has **not** been tested on a real NOVA.', '');
  L.push('Nothing here is presented as tested unless a ball has been hit with it on a real rig. Today that is one unit.', '');
  L.push('| Tier | Meaning |', '| --- | --- |', ...cat.tiers.map((t) => `| **${t.name}** | ${cell(t.blurb)} |`), '');

  L.push('## The list', '');
  for (const t of cat.tiers) {
    const list = cat.devices.filter((d) => d.tier === t.id);
    L.push(`### ${t.name} (${list.length})`, '');
    if (t.id === 'unsupported') {
      L.push('| Launch monitor | Why not |', '| --- | --- |', ...list.map((d) => `| ${cell(fullName(brandName(d.brand), d.name))} | ${cell(d.why)} |`), '');
    } else {
      L.push('| Launch monitor | Models | Comes in through | Licence of that connector |', '| --- | --- | --- | --- |',
        ...list.map((d) => `| ${cell(fullName(brandName(d.brand), d.name))} | ${cell(d.models.join(', '))} | ${cell(d.route === 'foresight-bridge' ? `the Foresight bridge and ${d.connector.name}` : link(d.connector.name, d.connector.url))} | ${cell(d.connector.license)} |`), '');
    }
  }

  L.push('## Connecting each one', '');
  L.push('The game\'s connection wizard shows the same steps, with this PC\'s address filled in and a live status light. It runs the first time the game starts and again from SETTINGS > LAUNCH MONITOR.', '');
  for (const t of cat.tiers) for (const d of cat.devices.filter((x) => x.tier === t.id)) L.push(...deviceSection(d, cat));

  const g = cat.generic;
  L.push('## Mine is not listed', '');
  L.push(...g.steps.map((s, i) => `${i + 1}. ${s}`), '');
  L.push('| Setting | Value |', '| --- | --- |', `| IP address | \`127.0.0.1\` when the connector runs on this PC, else this PC's network address |`, `| Port | \`${cat.port}\` |`, '');
  L.push(...g.notes.map((n) => `- ${n}`), '');
  L.push('Sources:', '', ...g.sources.map((s) => `- ${source(s)}`), '');

  L.push('## When it does not connect', '');
  L.push('`GET /api/connect/status` (and the wizard\'s status light) names the likely cause:', '');
  L.push('| What you see | Why | What to do |', '| --- | --- | --- |');
  L.push(`| CLOSE GSPRO / ANOTHER PROGRAM IS USING PORT ${cat.port} | GSPro, or another simulator, is open: it answers on the same port. The game says which program when Windows tells it. | Close it. The game takes the port by itself within a few seconds: no restart. |`);
  L.push('| WAITING FOR YOUR CONNECTOR | The port is open and nothing has connected. | Start the connector and press its Connect button. Check its address and port against the wizard\'s. |');
  L.push('| NOTHING HAS CONNECTED YET (a connector on another device) | Windows Firewall is the usual reason: the game cannot see that directly, so this is a likely cause, not a detected one. | Windows Security > Firewall > Allow an app through firewall: tick Private for the game. Check the connector has this PC\'s network address, not 127.0.0.1. |');
  L.push('| THE CONNECTOR DISCONNECTED | The connector closed, crashed or lost its network. | Start it again, or press Connect in it. |');
  L.push('| CONNECTED, BUT NO SHOT YET | The connector is talking to the game but the launch monitor is not sending shots. | In the connector, check the launch monitor shows as connected and ready; check the unit itself is ready. |');
  L.push('| THAT LOOKS WRONG (after the test ball) | The numbers are not a golf shot: usually units. A speed about half of what you expect means metres per second. | Start the game with `BIRDIE_SPEED_SCALE=2.23694`, or fix the unit in the connector. |');
  L.push('| The MLM2PRO connector says "GSPRO API Window Not Found" | With a local address it looks for GSPro\'s own window first. | Give it this PC\'s network address instead of 127.0.0.1. |');
  L.push('');
  // v4:nova
  L.push('For an OpenLaunch NOVA, which the game connects to by itself (GSPro being open does not matter to it):', '');
  L.push('| What you see | Why | What to do |', '| --- | --- | --- |');
  L.push('| SEARCHING FOR YOUR NOVA... | The game is asking the network for a NOVA. | Wait a few seconds. The NOVA must be on, and on the same network as this PC. |');
  L.push('| NO NOVA FOUND YET | Nothing answered for 12 seconds. The NOVA is off or still starting, it is on another network (a guest network counts as another), the router does not pass discovery between its devices, or Windows Firewall drops the answers. The game cannot tell these apart. It keeps searching. | Check the NOVA and the network. Or type the NOVA\'s address in the wizard (your router\'s list of devices shows it): that needs no discovery. |');
  L.push('| THIS PC CANNOT SEARCH THE NETWORK | The game could not open a socket to search with; the reason is shown. | Type the NOVA\'s address in the wizard. |');
  L.push('| FOUND 2 NOVAS | More than one answered. | Choose yours in the wizard. The choice is remembered. |');
  L.push('| FOUND IT, BUT IT DID NOT ANSWER / NO NOVA AT THAT ADDRESS YET | The NOVA was found (or an address was typed) and the connection to it did not open; the reason is shown. | The game keeps trying by itself. For a typed address, check it. |');
  L.push('| THE NOVA DISCONNECTED | The connection was open and closed. | Check the NOVA is still on. The game goes back to it by itself, and searches the network again if its address changed. |');
  L.push('| CONNECTED, BUT NO SHOT YET | The connection is open and no shot has arrived for 20 seconds. | Check the NOVA is ready and hit a full shot. This connection is untested on a real NOVA: if nothing ever arrives, please report it. |');
  L.push('');

  const c = cat.conformance;
  L.push('## Open Connect conformance', '');
  L.push(`The specification is <${c.spec}>. It gives one example message and three reply codes; it says nothing about framing, heartbeats, units or when the player information is sent. What real connectors send and expect was read from their source. Only protocol facts were taken, never code.`, '');
  L.push('| Connector | Licence | What matters to a server |', '| --- | --- | --- |', ...c.connectors.map((x) => `| ${link(x.name, x.url)} | ${cell(x.license)} | ${cell(x.facts)} |`), '');
  L.push('Gaps found in `lib/openconnect.js` and fixed (`test/openconnect-conformance.test.js` holds a case for each connector above):', '');
  L.push('| Gap | Fix |', '| --- | --- |', ...c.fixed.map((x) => `| ${cell(x.gap)} | ${cell(x.fix)} |`), '');
  L.push('Open questions, not changed:', '', ...c.open.map((x) => `- ${x}`), '');

  // v4:nova
  L.push('## The OpenLaunch NOVA: a direct connection', '');
  L.push('**Untested on a real NOVA.** Nobody has hit a ball with a NOVA into this game. What follows was built from OpenLaunch\'s developer guide (<https://github.com/OpenLaunchLabs/nova-developer-guide>, Apache-2.0) and tried only against a stand-in written from that guide (`test/helpers/fake-nova.js`). Only facts were taken from the guide, never code, and its Python examples were read, not run.', '');
  L.push('What the guide says, and what the game does with it:', '');
  L.push('- The NOVA is the server. It announces the service `_openapi-nova._tcp.local.` by mDNS, with its name ("NOVA" and its serial number), address, port (TCP 2921 by default) and a few facts about itself (model, manufacturer, serial, version). The game asks the network for that service (`lib/mdns.js`, a small DNS-SD browser on Node\'s own `dgram`: no added dependency) and connects **out** to what answers (`lib/nova.js`). Nothing has to be typed anywhere.');
  L.push('- To every client that connects, the NOVA pushes each shot as one JSON object in GSPro Open Connect shape (`DeviceID`, `Units`, `ShotNumber`, `APIversion`, `BallData` with `Speed` in mph, `SpinAxis`, `TotalSpin`, `HLA`, `VLA`, and `ShotDataOptions`). The game hands each object to the Open Connect server\'s own reader (`oc.inject` in `lib/openconnect.js`), so a NOVA\'s shot is read, checked and played exactly like a connector\'s: the same shot view, the same test ball in the wizard, the same "that looks wrong" hints, the same games. It is tagged `source: \'nova\'`.');
  L.push('- Objects usually end with a newline, which the guide does not promise, so they are framed by JSON boundaries: a line that is one object is taken as it is; otherwise objects are cut by brace depth, with strings respected.');
  L.push('- The interface is receive-only. The game never writes to the NOVA, not even the reply a connector gets.');
  L.push('- The NOVA also offers a WebSocket interface (`_openlaunch-ws._tcp.local.`, port 2920). The game does not use it.');
  L.push('');
  L.push('When things are not simple:', '');
  L.push('- **Several NOVAs answer.** The game does not guess: the wizard lists them by name and serial number, and the choice is remembered (`POST /api/connect/nova { pick }`).');
  L.push('- **Nothing answers.** Some routers do not pass discovery between their devices, and guest networks never do. The wizard then takes the NOVA\'s address as typed (`POST /api/connect/nova { manual: "192.168.1.50" }`, port 2921 unless one is added): that needs no discovery. It is remembered too; SEARCH AGAIN forgets it.');
  L.push('- **The connection drops.** The game tries the same address again after 1, 2, 5, then every 10 seconds. After two failures in a row it also searches the network again, and follows the NOVA if its address changed.');
  L.push('- **Windows Firewall.** No new question is expected: Windows asks about a program once, the first time it listens, and the game has listened (on its Open Connect port) since its first start. The connection to the NOVA is outgoing and is not affected. The search is: if that first question was answered with anything but Allow, Windows may drop the NOVA\'s answers. The fix is Windows Security > Firewall > Allow an app through firewall (tick Private for the game), or typing the address. This was reasoned from how Windows Firewall is documented to behave, not observed: the PC this was written on has it switched off.');
  L.push('');
  L.push('What the game trusts: nothing the NOVA says. It connects only to an address that came from discovery of that service on one of this PC\'s own networks (or in a private address range), or to one the player typed; never to a public address named by a discovery answer. It holds at most 1 MiB of unfinished stream and takes no object over 64 KiB. What arrives is only ever parsed as JSON, and its numbers go through the same checks as a connector\'s. The search listens on the mDNS port (UDP 5353, shared with other programs) and on one port of its own per network adapter; it answers no questions and announces nothing. The client runs only while the NOVA is the chosen launch monitor.', '');
  L.push('Not known: whether a real NOVA\'s messages match the guide\'s simulator in every field, whether it sends anything but shots on this port (the simulator does not), whether its announcements carry everything in one answer (the browser asks again for what is missing), and how it reports a putt.', '');

  const r = cat.roadmap;
  L.push('## Direct connections: roadmap', '');
  L.push('*Could we build a tool similar to GSPro Connect?*', '');
  L.push(r.answer, '');
  L.push('Recommended order. One of these is written and waits for a test on a real unit (the OpenLaunch NOVA, above). No other device driver has been written yet.', '');
  L.push('| # | Family | Realistic for an open-source project | Approach |', '| --- | --- | --- | --- |', ...r.items.map((x) => `| ${x.rank} | ${cell(x.family)} | ${x.realistic} | ${cell(x.approach)} |`), '');
  for (const x of r.items) {
    L.push(`**${x.rank}. ${x.family}.** ${x.what}`, '', ...x.sources.map((u) => `- ${/^https:/.test(u) ? `<${u}>` : `\`${u}\``}`), '');
  }
  L.push(...r.notes.map((n) => `- ${n}`), '');

  L.push('## For developers', '');
  L.push('### The catalogue', '');
  L.push('`lib/launch-monitors.json` is the data, self-contained (the README and the website read the same file); `lib/launch-monitors.js` is its loader and shape check. Per device: `id`, `brand`, `name`, `models`, `tier` (`tested` / `expected` / `community` / `unsupported`), `route` (`open-connect` / `foresight-bridge` / `nova`: the game connects to the device by itself / `none`), `address` (`local`: the connector runs on this PC; `lan`: it is given this PC\'s network address), `connector` (`name`, `url`, `license`), `alternatives`, `needs`, `steps` (each at most 64 characters: they are read from the hitting mat), `settings` (`label`, `value` with `{address}` and `{port}`), `notes`, `sources` (`url`, `note`, `confirmed`), `why` when it is not supported, and optionally `guide` (a `download` button on a step, a `warning`, and `checks`: steps the game ticks by itself when it sees a program `running` or `closed`, a connection `connected`, or the device `found` on the network). Also `generic` (the instructions for a connector that is not listed), `conformance` and `roadmap`, which this document prints.', '');
  L.push('After changing it: `node tools/arcade-dev/launch-monitors-doc.mjs --write`. `test/launch-monitors.test.js` fails while this file is stale.', '');
  L.push('### Endpoints (`lib/connect.js`)', '');
  L.push('| Route | Answer |', '| --- | --- |');
  L.push('| `GET /api/launch-monitors` | The catalogue (`tiers`, `brands`, `devices`, `generic`) plus `port` (this server\'s Open Connect port), `addresses` (this PC\'s IPv4 addresses, `[{ address, name, private }]`, likeliest first), `lanAddress`, `localAddress`, `chosen` (the saved choice or null). |');
  L.push('| `GET /api/connect/status` | Everything about the connection in one call, below. Also sent as the `connect` event on `/events` whenever it changes. |');
  L.push('| `POST /api/connect/device { id }` | Remember the chosen launch monitor: a catalogue id, `other` (not listed) or `none` (no launch monitor). `null` forgets it. Kept in `<data dir>/launch-monitor.json`. Answers the status. |');
  L.push('| `POST /api/connect/probe { on }` | Hold swings for the wizard\'s test ball: while on, every swing (launch monitor or `/api/test-shot`) is shown in the status (`probe.shot`) and played in no game, not recorded in the bag. Lets go by itself after 2 minutes unless renewed. Answers the status. |');
  L.push('| `POST /api/connect/nova { pick }` or `{ manual }` | Only while the chosen launch monitor is one the game connects to by itself (the NOVA): `pick` is the `key` of one of `nova.devices`; `manual` is an address to connect to instead of searching (`"192.168.1.50"`, `"192.168.1.50:2921"` or a host name), `null` to search again. Both are kept with the choice. Answers the status; 400 with `code` `NOT_NOVA`, `BAD_PICK` or `BAD_ADDRESS`. |');
  L.push('');
  L.push('```js', '// GET /api/connect/status',
    '{ ok: true, now, port: 921,',
    '  state: \'blocked\' | \'waiting\' | \'connected\' | \'ready\',     // the status light',
    '  connected, source: \'open-connect\' | \'foresight\' | \'nova\' | null, ready,',
    '  listener: { state: \'starting\' | \'listening\' | \'port-in-use\' | \'error\', listening, holder: \'loopback\' | \'wildcard\' | null,',
    '              holderName: \'GSPconnect\' | null, error, since },   // holderName: the program on the port (Windows)',
    '  clients: [{ address, local, deviceId, connectedAt, lastMessageAt, messages, shots, heartbeats }],',
    '  everConnected, connectedAt, lastDisconnectAt, lastMessageAt,',
    '  shots, lastShot: { seq, at, source, device, speedMph, vla, hla, totalSpin, spinAxis, check: { ok, issues: [{ id, text }] } },',
    '  foresight: { state, mode, active, idleReason, port, connections, shots, lastShotAt, lastError } | null,   // the bridge (docs/foresight-bridge.md)',
    '  nova: null |                                                 // only while the chosen launch monitor is on the \'nova\' route (lib/nova.js)',
    '    { on, state: \'searching\' | \'not-found\' | \'no-discovery\' | \'choose\' | \'connecting\' | \'unreachable\' | \'connected\',',
    '      untested: true, searching, searchingForMs,',
    '      devices: [{ key, name, serial, model, maker, version, address, port }],   // what answered the search',
    '      picked, manual,                                          // the remembered choice; the typed address in force',
    '      device: { key, name, serial, address, port, manual } | null,   // the one in use',
    '      connected, connectedAt, messages, shots, everConnected, lastConnectedAt, lastDropAt, attempts,',
    '      lastError: { id, text, at } | null, discovery: { ok, reason }, totals },',
    '  chosen: true, device: { id, name, brand, tier, route, address } | null, chosenAt,',
    '  probe: { on, shot: <like lastShot> | null },',
    '  addresses, lanAddress,',
    '  cause: { id, title, help } | null,   // the likely reason nothing is connected, or nothing is arriving',
    '  guide: { checks: [{ step, ok }] } | null }   // a guided device\'s steps the game can see done (ok: true, false, or null when it cannot tell)',
    '```', '');
  L.push('`cause.id`: `port-in-use`, `port-error`, `starting`, `no-connector`, `firewall`, `dropped`, `no-shots`, for the Foresight route `foresight-off`, `foresight-port`, `foresight-no-connector`, `foresight-error`, `foresight-waiting`, and for the NOVA route `nova-off`, `nova-searching`, `nova-not-found`, `nova-no-discovery`, `nova-choose`, `nova-connecting`, `nova-unreachable`, `nova-manual-failed`, `nova-dropped`, `nova-no-shots`.', '');
  L.push('At boot the hub first checks whether another program already answers on `127.0.0.1` at the port (GSPro\'s Open API does): Windows would otherwise let the game listen on every address and still hand the local connections to the other program, with no error at all. A taken port is reported, retried every 3 seconds and taken over without a restart.', '');
  L.push('### The wizard (`public/arcade/connect.js`, `connect.css`)', '');
  L.push('```js', 'import { ConnectWizard } from \'./arcade/connect.js\';', '',
    'const wizard = new ConnectWizard({ root, fetchJson, audio, events, onDone });',
    'wizard.dispose();', '',
    'ConnectWizard.overlay({ fetchJson, audio, events, onDone });   // full screen over any page', '```', '');
  L.push('- `root`: the element it fills. `fetchJson(url, opts) -> Promise<json | null>` (default: `fetch`).');
  L.push('- `audio`: the `ArcadeAudio` or null. Only `audio?.cue?.(\'ui-tick\' | \'ui-confirm\' | \'ui-back\')`, one sound per action, never a loop.');
  L.push('- `events`: the page\'s `EventSource` on `/events` (optional): it follows the `connect` event, and asks for the status every 1.5 s as well.');
  L.push('- `onDone({ device, connected, tested })`: called once, when the player leaves the last screen. `css: false` if the page links `arcade/connect.css` itself.');
  L.push('- Keys (taken while it is mounted): arrows choose, Enter selects, Esc or Backspace goes back. Mouse works too.');
  L.push('- The flow is a pure state machine (`reduce(state, action, catalogue)`, exported with `initialState`, `buttonsOf`, `lightOf`, `shotText`), tested under Node in `test/connect-wizard.test.mjs`.');
  L.push('');
  L.push('Screens: **SELECT YOUR LAUNCH MONITOR** (brands, then models, each with its tier; I DON\'T HAVE ONE; MINE ISN\'T LISTED), **GET CONNECTED** (that device\'s steps one at a time, the values to type, the status light, the Foresight bridge\'s panel for a Foresight unit), **HIT A BALL** (waits for one real shot and shows its speed, launch, direction and spin: "WE SEE YOU: 142 MPH", with a "that looks wrong" hint when the numbers are not a golf shot), **YOU\'RE OFF TO THE RACES** (on to the main menu). A unit that is not supported gets a screen that says why and offers test swings.', '');
  L.push('For the NOVA, GET CONNECTED follows the game\'s own search instead of a connector: the status light reads SEARCHING FOR YOUR NOVA..., then FOUND: and its name with a tick (the first step ticks with it), then CONNECTED; the wizard offers HIT A BALL as soon as the connection is open. When several NOVAs answer it lists them to choose from, and when none does it says what to check and shows a field for the NOVA\'s address. This uses the same ticks as a guided device (`guideOf`, `ticksIn`), with `novaIn(status, deviceId)` for the list and the field.', '');
  L.push('### The first-run rule', '');
  L.push('The wizard is due when `GET /api/connect/status` answers `chosen: false` and `connected: false`. Choosing anything in it (a device, MINE ISN\'T LISTED, I DON\'T HAVE ONE) posts `/api/connect/device`, so `chosen` is true from then on and the wizard does not come back by itself; SETTINGS > LAUNCH MONITOR runs it again. The shell (`public/arcade/shell.js`) mounts it on its `connect` screen, which is a menu screen, so swings are already dropped there; the wizard holds its own test ball as well (`/api/connect/probe`), so it also works with no shell around it (`?connect=1` on the simulator opens it as an overlay).', '');
  L.push('### Trying it with no hardware', '');
  L.push('```', 'node tools/arcade-dev/fake-connector.mjs --port <the server\'s Open Connect port> --shot-after 10', '```', '');
  L.push('connects like a real connector, says the monitor is ready, sends heartbeats and one specification-shaped shot. `--port` is required: it must never be pointed at a game somebody is playing.', '');
  L.push('For the NOVA route there is no such tool in this project. The tests use a stand-in (`test/helpers/fake-nova.js`: a TCP server on this PC that pushes the guide\'s shot message) with discovery replaced by a function; `test/mdns.test.js` tries the real search against a responder of its own on this PC\'s multicast. OpenLaunch\'s developer guide ships a simulator of its own; this project has not run it.', '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { CATALOGUE } = require('../../lib/launch-monitors.js');
  const text = render(CATALOGUE);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(DOC_FILE, text);
    console.log(`wrote ${path.relative(ROOT, DOC_FILE)} (${text.split('\n').length} lines)`);
  } else if (process.argv.includes('--check')) {
    const have = fs.existsSync(DOC_FILE) ? fs.readFileSync(DOC_FILE, 'utf8').replace(/\r\n/g, '\n') : '';
    if (have !== text) {
      console.error('docs/launch-monitors.md is stale: run  node tools/arcade-dev/launch-monitors-doc.mjs --write');
      process.exit(1);
    }
    console.log('docs/launch-monitors.md is up to date');
  } else process.stdout.write(text);
}
