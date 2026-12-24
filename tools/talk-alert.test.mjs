// Build 1122: incoming Talk alerts — recent-open eligibility, cooldown,
// self-exclusion, private vs crew targeting, and the in-app banner copy.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const talk = require('../talk-alert.js');
const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const srv = readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
const sw = readFileSync('public/sw.js', 'utf8').replace(/\r\n/g, '\n');
const rules = readFileSync('database.rules.json', 'utf8');

let fails = 0;
const check = (ok, label) => { console.log((ok ? 'ok    ' : 'FAIL  ') + label); if (!ok) fails++; };

const now = 1_700_000_000_000;
const min = 60 * 1000;

// 1. recent-open eligibility
check(talk.TALK_RECENT_MS === 45 * min, 'recently-open window is 45 minutes');
check(talk.recentlyOpen({ appOpenTs: now - 10 * min }, now) === true, 'opened 10 minutes ago is recent');
check(talk.recentlyOpen({ fgTs: now - 40 * min }, now) === true, 'a 40-minute-old foreground heartbeat is still recent');
check(talk.recentlyOpen({ sessionTs: now - 44 * min }, now) === true, 'a session stamp inside 45 minutes counts');
check(talk.recentlyOpen({ appOpenTs: now - 46 * min }, now) === false, 'opened 46 minutes ago is stale');
check(talk.recentlyOpen({ appOpenTs: now - 5 * 60 * min }, now) === false, 'opened 5 hours ago is stale');
check(talk.recentlyOpen({}, now) === false, 'no last-open stamp is treated as stale');
check(talk.recentlyOpen({ pushTs: now - 2 * 24 * 60 * min }, now) === false, 'a two-day-old push registration does not count as recent');

// 2. cooldown / throttling
{
  const store = new Map();
  const key = talk.cooldownKey('caller', 'lexi', 'gv_crew_a~b');
  check(talk.talkCooldownHit(store, key, now, talk.TALK_COOLDOWN_MS) === false, 'the first Talk alert is allowed');
  check(talk.talkCooldownHit(store, key, now + 10 * 1000, talk.TALK_COOLDOWN_MS) === true, 'a second alert 10s later is throttled');
  check(talk.talkCooldownHit(store, key, now + 46 * 1000, talk.TALK_COOLDOWN_MS) === false, 'an alert after the 45s cooldown is allowed');
  check(talk.TALK_COOLDOWN_MS === 45 * 1000, 'cooldown is 45 seconds');
}

// 3. self-exclusion
check(talk.isSelfTarget('jace', ['jace', 'acct']) === true, 'the caller is never a recipient');
check(talk.isSelfTarget('lexi', ['jace']) === false, 'someone else is a valid recipient');
{
  const d = talk.decideTalkAlert({
    uid: 'jace', caller: 'jace', callerIds: ['jace'],
    stamps: { appOpenTs: now - min, fg: 0 }, now
  });
  check(d.action === 'skip' && d.reason === 'self', 'decideTalkAlert skips the caller');
}

// 4. private vs crew targeting
check(talk.talkTargets({ kind: 'call', caller: 'jace', targets: ['lexi', 'jace', 'lexi'] }).join() === 'lexi',
  'a private Talk alerts only the named person, not the caller');
check(talk.talkTargets({ kind: 'channel', caller: 'jace', members: ['jace', 'lexi', 'jax', 'lexi'] }).join() === 'lexi,jax',
  'a crew Talk alerts every other member once');
check(talk.talkTargets({ kind: 'call', caller: 'jace', targets: [] }).length === 0,
  'a private Talk with no target alerts nobody');

// 5. decide: stale / foreground banner / background push / already in room
{
  const stale = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', stamps: { appOpenTs: now - 3 * 60 * min }, now
  });
  check(stale.action === 'skip' && stale.reason === 'stale', 'a stale recipient is not notified');
}
{
  const fg = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', stamps: { appOpenTs: now - 20 * 1000, fg: 1 }, now
  });
  check(fg.action === 'banner' && fg.reason === 'foreground', 'someone with the app on screen gets the in-app banner, not a push');
}
{
  const bg = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', stamps: { appOpenTs: now - 12 * min, fg: 0 }, now
  });
  check(bg.action === 'push' && bg.reason === 'recent-background', 'someone who had the app open recently and is now backgrounded gets a push');
}
{
  const inRoom = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', voiceRoom: 'gv_crew_ALL',
    stamps: { appOpenTs: now - min, fg: 0, voice: 'gv_crew_ALL' }, now
  });
  check(inRoom.action === 'skip' && inRoom.reason === 'already-in-room', 'someone already in that talk room is not buzzed');
}
{
  const store = new Map();
  const first = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', voiceRoom: 'gv_x', group: 'crew',
    stamps: { appOpenTs: now - min, fg: 0 }, now, cooldownStore: store
  });
  const second = talk.decideTalkAlert({
    uid: 'lexi', caller: 'jace', voiceRoom: 'gv_x', group: 'crew',
    stamps: { appOpenTs: now - min, fg: 0 }, now: now + 5000, cooldownStore: store
  });
  check(first.action === 'push' && second.action === 'skip' && second.reason === 'cooldown',
    'rapid PTT taps do not send a second push inside the cooldown');
}

// 6. banner copy
{
  const copy = talk.talkAlertCopy('Lexi');
  check(copy.title === 'Lexi is trying to talk to you', 'push title names the caller');
  check(copy.body === 'Tap to listen/talk', 'push body tells them to tap');
  check(copy.banner === 'Lexi is trying to talk to you — Tap to listen/talk', 'banner copy matches the request');
  check(talk.talkAlertCopy('').title === 'Someone is trying to talk to you', 'a missing name falls back to Someone');
}

// 7. wiring
check(/require\('\.\/talk-alert'\)/.test(srv), 'the server loads the Talk alert helpers');
check(/app\.post\('\/app-open'/.test(srv), 'the server accepts last-open stamps');
check(/_talkAlertDecision/.test(srv) && /foreground-banner/.test(srv), 'voice pushes consult recency and skip a foreground OS banner');
check(/talkAlert\.isSelfTarget/.test(srv), 'direct Talk pushes skip the caller');
check(/"_appOpen": \{ "\.read": false, "\.write": false \}/.test(rules), 'last-open stamps are server-only');
check(/window\._stampAppOpen/.test(idx) && /\/app-open/.test(idx), 'the page stamps last-open while it is visible');
check(/currentUser[\s\S]{0,80}if \(!u\) return/.test(idx.slice(idx.indexOf('window._stampAppOpen'), idx.indexOf('window._stampAppOpen') + 900)),
  'last-open stamps wait until the session is signed in');
check(/is trying to talk to you/.test(idx) && /Tap to listen\/talk/.test(idx), 'Talk start uses the incoming-talk wording');
check(/window\._incomingTalkCopy/.test(idx) && /vinc-sub/.test(idx), 'the in-app banner uses the incoming-talk copy');
check(/document\.visibilityState === 'visible'\) \{ window\._showIncomingVoice/.test(idx),
  'a visible page shows the incoming-talk banner');
check(/__glIncomingTalk/.test(sw) && /__glIncomingTalk/.test(idx),
  'a visible web client turns a Talk push into the in-app banner');
check(/now - \(window\._lastVoiceTxPush \|\| 0\) < 45000/.test(idx), 'key-up alerts are debounced to 45 seconds');
check(/senderId: \(typeof userId/.test(idx), 'direct Talk pushes identify the caller device');
check(talk.isAutoTalkKind('call') && talk.isAutoTalkKind('channel') && !talk.isAutoTalkKind(''),
  'automatic Talk kinds are gated; an explicit Notify is not');

// Banner helper from the shipped page
{
  const a = idx.indexOf('window._incomingTalkCopy = function');
  const b = idx.indexOf('window._showIncomingVoice = function');
  check(a >= 0 && b > a, 'incoming-talk copy helper is in the page');
  if (a >= 0 && b > a) {
    const win = {};
    new Function('window', idx.slice(a, b))(win);
    const c = win._incomingTalkCopy('Jax');
    check(c.banner === 'Jax is trying to talk to you — Tap to listen/talk', 'page banner helper matches the requested wording');
    check(win._incomingTalkCopy('Lexi (channel)').title === 'Lexi is trying to talk to you',
      'channel suffix is stripped from the banner name');
  }
}

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nall pass');
process.exit(fails ? 1 : 0);
