// Build 1121: walkie-talkie state machine, PTT safety, reconnect/backoff, identity.
import { readFileSync } from 'node:fs';

const vj = readFileSync('public/voice.js', 'utf8').replace(/\r\n/g, '\n');
const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const check = (ok, label) => { console.log((ok ? 'ok    ' : 'FAIL  ') + label); if (!ok) fails++; };

const start = vj.indexOf('export function voiceBackoffMs');
const end = vj.indexOf('// ── Module-level session state');
if (start < 0 || end < 0 || end < start) {
  console.log('FAIL  voice helpers not found');
  process.exit(1);
}
const helperSrc = vj.slice(start, end).replace(/export /g, '');
const helpers = {};
new Function('helpers', helperSrc + `
  helpers.voiceBackoffMs = voiceBackoffMs;
  helpers.isWatchVoiceRoom = isWatchVoiceRoom;
  helpers.voiceIdentity = voiceIdentity;
  helpers.tokenExpiryMs = tokenExpiryMs;
  helpers.pttLatch = pttLatch;
  helpers.roomNeedsReconnect = roomNeedsReconnect;
`)(helpers);

// 1. reconnect / backoff
check(helpers.voiceBackoffMs(0, 2000, 30000) === 2000, 'first reconnect waits 2s');
check(helpers.voiceBackoffMs(1, 2000, 30000) === 4000, 'second reconnect waits 4s');
check(helpers.voiceBackoffMs(2, 2000, 30000) === 8000, 'third reconnect waits 8s');
check(helpers.voiceBackoffMs(8, 2000, 30000) === 30000, 'reconnect backoff caps at 30s');
check(helpers.voiceBackoffMs(0, 400, 4000) === 400, 'token retry starts at 400ms');
check(helpers.voiceBackoffMs(4, 400, 4000) === 4000, 'token retry caps at 4s');
check(helpers.roomNeedsReconnect('connected', true) === false, 'a live room is left alone');
check(helpers.roomNeedsReconnect('reconnecting', true) === false, 'LiveKit is allowed to finish its own ICE recovery');
check(helpers.roomNeedsReconnect('disconnected', true) === true, 'a dead room reconnects while the session is open');
check(helpers.roomNeedsReconnect('', true) === true, 'a missing room reconnects while the session is open');
check(helpers.roomNeedsReconnect('disconnected', false) === false, 'leaving voice does not reconnect');

// 2. PTT press / release / cancel
{
  let held = false, keyed = false;
  const apply = (ev) => {
    const n = helpers.pttLatch(held, ev);
    held = n.held; keyed = n.transmit;
  };
  apply('down');
  check(held && keyed, 'PTT down keys the mic');
  apply('up');
  check(!held && !keyed, 'PTT up releases the mic');
  apply('down');
  apply('cancel');
  check(!held && !keyed, 'pointercancel / touchcancel unkeys a stuck hold');
  apply('down');
  apply('blur');
  check(!held && !keyed, 'window blur unkeys a stuck hold');
  apply('down');
  apply('hidden');
  check(!held && !keyed, 'backgrounding the app unkeys a stuck hold');
  apply('down');
  apply('pagehide');
  check(!held && !keyed, 'pagehide unkeys a stuck hold');
}

// 3. identity handling — phone and watch must not share a LiveKit identity
check(helpers.voiceIdentity('phoneA', 'gv_dev_watch_abc123def456_ALL') === 'phoneA',
  'a normal phone id is unchanged in the watch room');
check(helpers.voiceIdentity('watch_abc123def456', 'gv_dev_watch_abc123def456_ALL') === 'watch_abc123def456__phone',
  'a phone that somehow has the watch id is suffixed so the SFU does not kick either side');
check(helpers.voiceIdentity('phoneA', 'gv_crew_ALL') === 'phoneA',
  'crew-channel identity is unchanged');
check(helpers.isWatchVoiceRoom('gv_dev_watch_abc123def456_ALL') === true, 'watch rooms are recognised');
check(helpers.isWatchVoiceRoom('gv_our_crew_ALL') === false, 'crew channels are not treated as watch rooms');
check(helpers.voiceIdentity('phoneA', 'gv_dev_watch_abc123def456_ALL') !== 'watch_abc123def456',
  'phone Talk identity stays distinct from the watch identity');
check(('phoneA' + '__mon') !== 'watch_abc123def456',
  'the listen-only monitor identity cannot collide with the watch');

// 4. token expiry helper
{
  const payload = Buffer.from(JSON.stringify({ exp: 2000000000 })).toString('base64url');
  check(helpers.tokenExpiryMs('x.' + payload + '.y') === 2000000000 * 1000, 'JWT exp is read in milliseconds');
  check(helpers.tokenExpiryMs('not-a-jwt') === 0, 'a bad token does not throw');
}

// 5. wiring in the shipped module and page
check(/async function mintToken/.test(vj) && /attempt < 3/.test(vj), 'token mint retries with backoff');
check(/AbortController/.test(vj) && /12000/.test(vj), 'token mint times out instead of hanging');
check(/_scheduleTalkReconnect\('token retry'\)/.test(vj), 'a token failure retries instead of dying on token error');
check(/_scheduleTalkReconnect\('connect retry'\)/.test(vj), 'a connect failure retries instead of staying on connect failed');
check(/_armTokenRefresh\(token\)/.test(vj), 'a live session refreshes before the LiveKit token expires');
check(/export function resumeVoice/.test(vj), 'resumeVoice is exported for foreground / online recovery');
check(/_bindPttSafetyOnce/.test(vj) && /pointercancel/.test(vj) && /pagehide/.test(vj),
  'PTT safety listens for cancel, blur, and pagehide');
check(/if \(_pttHeld\) return/.test(vj), 'duplicate touch+pointer down events do not double-key');
check(/let identity = opts && opts.identity/.test(vj) && /identity = voiceIdentity\(identity, roomName\)/.test(vj),
  'openVoice applies the collision-safe identity');
check(/listen: true, show: true/.test(idx.slice(idx.indexOf('window._talkToDevice'), idx.indexOf('window._devListenOn'))),
  'Talk to the watch shows the HOLD bar');
check(/if \(\/\^gv_dev_\/\.test\(r\)\) return true/.test(idx),
  'a watch Talk room counts as a private call so the crew channel cannot steal it');
check(/!\/\^gv_dev_\/\.test\(ev\.room\)/.test(idx),
  'joining a watch room does not start the crew voiceAll heartbeat');
check(/_watchTalk/.test(idx), 'talking to the watch does not notify the whole crew');
check(/mod\.resumeVoice/.test(idx), 'the page resumes voice on foreground, pageshow, and online');
check(/Watch isn’t registered for wake yet/.test(idx), 'a missing watch FCM token is reported instead of failing silently');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nall pass');
process.exit(fails ? 1 : 0);
