// Incoming walkie-talkie alerts: who counts as "had the app open recently",
// who is skipped, and how often the same caller may buzz the same person.
//
// Recency uses the existing GroundLink foreground heartbeat (fgTs, 45 s while
// the page is visible) plus a durable last-open stamp. 45 minutes is long
// enough to cover a lock-screen / pocket gap after someone actually used
// GroundLink, and short enough that a phone last opened this morning stays quiet.

'use strict';

const TALK_RECENT_MS = Math.max(60 * 1000, parseInt(process.env.TALK_RECENT_MS || '', 10) || (45 * 60 * 1000));
const TALK_COOLDOWN_MS = Math.max(5 * 1000, parseInt(process.env.TALK_COOLDOWN_MS || '', 10) || (45 * 1000));
const TALK_FG_MS = Math.max(30 * 1000, parseInt(process.env.TALK_FG_MS || '', 10) || (2 * 60 * 1000));

const AUTO_TALK_KINDS = { call: 1, channel: 1, missed: 1, vm: 1 };

function talkAlertCopy(fromName) {
  const name = String(fromName || 'Someone').trim() || 'Someone';
  return {
    title: name + ' is trying to talk to you',
    body: 'Tap to listen/talk',
    banner: name + ' is trying to talk to you — Tap to listen/talk'
  };
}

function isAutoTalkKind(kind) {
  return !!AUTO_TALK_KINDS[String(kind || '')];
}

// stamps: last-open times in ms. Missing / zero values are ignored.
function lastOpenTs(stamps) {
  const s = stamps || {};
  const vals = [s.appOpenTs, s.presenceTs, s.fgTs, s.pushTs, s.sessionTs]
    .map(function (n) { return +n || 0; })
    .filter(function (n) { return n > 0; });
  return vals.length ? Math.max.apply(null, vals) : 0;
}

function recentlyOpen(stamps, now, windowMs) {
  const last = lastOpenTs(stamps);
  if (!last) return false;
  const win = windowMs == null ? TALK_RECENT_MS : windowMs;
  return ((now == null ? Date.now() : now) - last) <= win;
}

function isForeground(stamps, now, fgMs) {
  const s = stamps || {};
  const t = now == null ? Date.now() : now;
  const win = fgMs == null ? TALK_FG_MS : fgMs;
  if (s.fg && s.appOpenTs && (t - s.appOpenTs) <= win) return true;
  if (s.fgTs && (t - s.fgTs) <= win) return true;
  return false;
}

function alreadyInTalkRoom(stamps, voiceRoom) {
  const room = String(voiceRoom || '');
  if (!room) return false;
  return String((stamps && stamps.voice) || '') === room;
}

function isSelfTarget(uid, callerIds) {
  const id = String(uid || '');
  if (!id) return true;
  const set = callerIds instanceof Set ? callerIds : new Set([].concat(callerIds || []).map(String));
  return set.has(id);
}

// Private Talk notifies only the named people. Crew / channel Talk notifies
// every member except the caller. Either list is de-duplicated.
function talkTargets(opts) {
  const o = opts || {};
  const caller = String(o.caller || '');
  const kind = String(o.kind || '');
  const raw = (kind === 'channel')
    ? [].concat(o.members || [])
    : [].concat(o.targets || o.members || []);
  const out = [];
  const seen = new Set();
  raw.forEach(function (u) {
    const id = String(u || '');
    if (!id || id === caller || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  });
  return out;
}

function cooldownKey(caller, recipient, room) {
  return String(caller || '') + '|' + String(recipient || '') + '|' + String(room || '');
}

function talkCooldownHit(store, key, now, coolMs) {
  const map = store || new Map();
  const t = now == null ? Date.now() : now;
  const win = coolMs == null ? TALK_COOLDOWN_MS : coolMs;
  const prev = map.get(key);
  if (prev && (t - prev) < win) return true;
  map.set(key, t);
  if (map.size > 800) {
    for (const [k, ts] of map) { if (t - ts > win) map.delete(k); }
  }
  return false;
}

// One decision for a single recipient of an automatic Talk alert.
// action: 'skip' | 'banner' | 'push'
//   banner — app is in front; the page shows the in-app prompt, no OS push
//   push   — had the app open recently and is now backgrounded / locked
function decideTalkAlert(opts) {
  const o = opts || {};
  const now = o.now == null ? Date.now() : o.now;
  if (isSelfTarget(o.uid, o.callerIds || [o.caller])) {
    return { action: 'skip', reason: 'self' };
  }
  if (alreadyInTalkRoom(o.stamps, o.voiceRoom)) {
    return { action: 'skip', reason: 'already-in-room' };
  }
  if (!recentlyOpen(o.stamps, now, o.recentMs)) {
    return { action: 'skip', reason: 'stale' };
  }
  if (o.cooldownStore && talkCooldownHit(o.cooldownStore, cooldownKey(o.caller, o.uid, o.voiceRoom || o.group), now, o.coolMs)) {
    return { action: 'skip', reason: 'cooldown' };
  }
  if (isForeground(o.stamps, now, o.fgMs)) {
    return { action: 'banner', reason: 'foreground' };
  }
  return { action: 'push', reason: 'recent-background' };
}

module.exports = {
  TALK_RECENT_MS,
  TALK_COOLDOWN_MS,
  TALK_FG_MS,
  talkAlertCopy,
  isAutoTalkKind,
  lastOpenTs,
  recentlyOpen,
  isForeground,
  alreadyInTalkRoom,
  isSelfTarget,
  talkTargets,
  cooldownKey,
  talkCooldownHit,
  decideTalkAlert
};
