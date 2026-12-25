// Build 1128: after walkie-talkie use, Android Auto must not duck every few seconds.
// Locks the policy that idle GroundLink never plays silent audio, never wakes LiveKit
// playback on a timer, and never holds car-audio / communication mode with nobody talking.
import { readFileSync } from 'node:fs';

const vj = readFileSync('public/voice.js', 'utf8').replace(/\r\n/g, '\n');
const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const main = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/MainActivity.java', 'utf8');
let fails = 0;
const check = (ok, label) => { console.log((ok ? 'ok    ' : 'FAIL  ') + label); if (!ok) fails++; };

check(/var APP_BUILD = 1129;/.test(idx) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1129,
  'build is 1129 in the page and version.json');
check(/\{ b: 1128, t: 'Walkie-talkie no longer dips truck volume'/.test(idx),
  'changelog still records the 1128 truck-volume note');

const start = vj.indexOf('export function voiceBackoffMs');
const end = vj.indexOf('// ── Module-level session state');
if (start < 0 || end < 0 || end < start) {
  console.log('FAIL  voice helpers not found');
  process.exit(1);
}
const helperSrc = vj.slice(start, end).replace(/export /g, '');
const helpers = {};
new Function('helpers', helperSrc + `
  helpers.isAppleMobileUA = isAppleMobileUA;
  helpers.shouldPlaySilentUnlock = shouldPlaySilentUnlock;
  helpers.shouldWakeLiveKitAudio = shouldWakeLiveKitAudio;
  helpers.shouldHoldCarAudio = shouldHoldCarAudio;
  helpers.shouldPauseIdleRemoteAudio = shouldPauseIdleRemoteAudio;
`)(helpers);

check(helpers.isAppleMobileUA('Mozilla/5.0 (Linux; Android 14)', 5) === false, 'an Android phone is not treated as iOS');
check(helpers.isAppleMobileUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5) === true, 'an iPhone is treated as iOS');
check(helpers.isAppleMobileUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5) === true, 'an iPad desktop UA is treated as iOS');

check(helpers.shouldPlaySilentUnlock({ ios: false, userGesture: true }) === false,
  'Android never plays the silent iOS unlock buffer');
check(helpers.shouldPlaySilentUnlock({ ios: true, userGesture: true }) === true,
  'an iPhone tap may play the silent unlock buffer');
check(helpers.shouldPlaySilentUnlock({ ios: true, timer: true, userGesture: true }) === false,
  'even iOS does not play the silent unlock on a timer');
check(helpers.shouldPlaySilentUnlock({ ios: true, incomingSpeech: true }) === true,
  'iOS may unlock when real incoming speech arrives');

check(helpers.shouldWakeLiveKitAudio({ ios: false, timer: true }) === false,
  'Android does not wake LiveKit audio on a timer');
check(helpers.shouldWakeLiveKitAudio({ ios: true, timer: true }) === false,
  'iOS does not wake LiveKit audio on a timer either');
check(helpers.shouldWakeLiveKitAudio({ ios: false, resumePlayback: true }) === false,
  'Android foreground resume does not startAudio while idle');
check(helpers.shouldWakeLiveKitAudio({ ios: true, resumePlayback: true }) === true,
  'iOS may resume a previously unlocked playback session');
check(helpers.shouldWakeLiveKitAudio({ incomingSpeech: true }) === true,
  'incoming walkie-talkie speech wakes playback on every phone');
check(helpers.shouldWakeLiveKitAudio({ transmitting: true }) === true,
  'holding Talk wakes playback');
check(helpers.shouldWakeLiveKitAudio({ ios: true, userGesture: true }) === true,
  'an iPhone tap may start audio so Tap to hear still works');
check(helpers.shouldWakeLiveKitAudio({ hearTap: true }) === true,
  'Tap to hear may start audio on every phone');

check(helpers.shouldHoldCarAudio({}) === false, 'idle rooms do not hold car-audio mode');
check(helpers.shouldHoldCarAudio({ micOn: true }) === true, 'transmitting holds car-audio mode');
check(helpers.shouldHoldCarAudio({ remoteTalking: true }) === true, 'hearing someone holds car-audio mode');
check(helpers.shouldHoldCarAudio({ monitorTalking: true }) === true, 'a talking watch holds car-audio mode');
check(helpers.shouldPauseIdleRemoteAudio({}) === true, 'idle remote <audio> elements pause so they release focus');
check(helpers.shouldPauseIdleRemoteAudio({ remoteTalking: true }) === false, 'remote audio stays playing during speech');

const resume = vj.slice(vj.indexOf('export function resumeVoice'), vj.indexOf('function _sessConnecting'));
check(!/unlockAudio\(/.test(resume), 'resumeVoice does not call unlockAudio / play a silent buffer');
check(/_wakeLiveKitAudio\(\{ resumePlayback: true/.test(resume),
  'resumeVoice only wakes LiveKit through the idle-safe helper');
check(/if \(_speechActive\(\)\) \{ try \{ slot\.room\.startAudio/.test(resume),
  'monitor startAudio on resume only happens while someone is talking');

const unlock = vj.slice(vj.indexOf('export function unlockAudio'), vj.indexOf('// ── Public: open a voice session'));
check(/shouldPlaySilentUnlock\(\{ ios, userGesture: true \}\)/.test(unlock),
  'unlockAudio gates the silent buffer to iOS');
check(!/createBuffer\(1, 1, 22050\)/.test(unlock) || /if \(shouldPlaySilentUnlock/.test(unlock),
  'the silent buffer is inside the iOS gate');

check(!/if \(\(monRetryCount\[id\] \|\| 0\) < 3\) _setCarAudio\(true\)/.test(vj),
  'a listen-only monitor connect no longer pre-starts the 1.5s car-audio poll');
check(/TrackMuted/.test(vj) && /TrackUnmuted/.test(vj),
  'muted idle PTT tracks pause and unmute starts playback');
check(/shouldTreatRemoteTrackAsSpeech\(\{ muted: !!\(pub && pub\.isMuted\), subscribed: true \}\)/.test(vj)
  && /try \{ el\.pause\(\); \} catch \(e\) \{\} return;/.test(vj),
  'a newly subscribed muted track is not played');
check(/_pauseRemoteAudioElements/.test(vj) && /_suspendIdleWebAudio/.test(vj),
  'idle playback pauses remote audio and suspends Android WebAudio');
check(/shouldWakeLiveKitAudio\(\{\s*ios: _appleMobile\(\),\s*userGesture: !!\(session && !session\.listen\)/.test(vj),
  'an idle Android auto-join does not startAudio just because the room connected');

const once = idx.slice(idx.indexOf('(function _unlockAudioOnce()'), idx.indexOf('// Play a short chime'));
check(/if \(window\._audioUnlockDone\) return;/.test(once),
  'the page-wide audio unlock runs once, not on every tap');
check(/if \(ios\) \{/.test(once) && /createBuffer\(1, 1, 22050\)/.test(once),
  'the page-wide silent buffer is iOS-only');
check(/if \(ios && m && m\.unlockAudio\)/.test(once),
  'the page-wide tap does not call unlockAudio on Android');

check(/if \(_isIOSVoice\(\) && mod\.unlockAudio\) mod\.unlockAudio\(\);/.test(idx),
  'joining the crew channel unlocks audio only on iOS');
check(/if \(a && !on && a\.stopMediaMode\) a\.stopMediaMode\(\);/.test(idx)
  && !/if \(on && a\.startMediaMode\) a\.startMediaMode\(\); else if \(!on && a\.stopMediaMode\)/.test(idx),
  'the car-radio setting cannot start the routing poll while nobody is talking');

check(/handler\.postDelayed\(this, 1500\)/.test(main) || /handler\.postDelayed\(poll, 1500\)/.test(main),
  'the native routing poll is still the 1.5s re-assert used during speech');
check(/if \(am\.getCommunicationDevice\(\) != null\) am\.clearCommunicationDevice\(\);/.test(main),
  'the native poll still refuses to clear a communication device that is already clear');
check(/if \(!active\) return;/.test(main),
  'the native poll stops when media mode is turned off');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nall pass');
process.exit(fails ? 1 : 0);
