// Build 1121: watch wake / claim / schedule paths that live Firebase rules currently block.
import { readFileSync } from 'node:fs';

const srv = readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
const rules = readFileSync('database.rules.json', 'utf8');
const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const check = (ok, label) => { console.log((ok ? 'ok    ' : 'FAIL  ') + label); if (!ok) fails++; };

check(/app\.post\('\/watch\/hello'/.test(srv), 'watch hello endpoint exists');
check(/app\.get\('\/watch\/state'/.test(srv), 'watch state endpoint exists');
check(/_dbSet\('gl\/_devices\/' \+ device \+ '\/fcmToken'/.test(srv), 'hello writes the wake token with admin access');
check(/_dbSet\('gl\/_deviceShares\/' \+ code, device\)/.test(srv), 'hello publishes the link code with admin access');
check(/sched: sched \|\| null/.test(srv) && /ownerName: ownerName \|\| null/.test(srv),
  'watch endpoints return schedule and owner name');
check(/rateLimit\(30, 60000\).*\/watch\/hello|app\.post\('\/watch\/hello', rateLimit\(30, 60000\)/.test(srv),
  'watch hello is rate-limited');
check(/unknown-device/.test(srv), 'state refuses a device that has never reported live');

check(/"fcmToken"\s*:\s*\{[\s\S]*?newData\.isString\(\)/.test(rules),
  'rules let the unauthenticated watch write a format-checked FCM token');
check(/"sched"\s*:\s*\{[\s\S]*?"\.read": true/.test(rules),
  'rules let the watch read its voice-hours schedule');
check(/"ownerName"\s*:\s*\{[\s\S]*?"\.read": true/.test(rules),
  'rules let the watch read whether it has been claimed');
check(/"_deviceShares"[\s\S]*?"\.write": "\(!data\.exists\(\) \|\| newData\.val\(\) === data\.val\(\)\)/.test(rules),
  'link codes are first-writer-wins so a watch can publish without auth and nobody can steal a code');
check(/"owner"\s*:\s*\{[\s\S]*?"\.write": "auth != null/.test(rules),
  'device owner writes stay signed-in');
check(/Always the device's own registered token/.test(srv),
  'wake-device still ignores a caller-supplied FCM token');

check(/\/wake-device/.test(idx), 'the phone still wakes the watch through the signed-in server endpoint');
check(/gv_dev_/.test(idx), 'the phone still joins the watch LiveKit room gv_dev_<id>_ALL');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nall pass');
process.exit(fails ? 1 : 0);
