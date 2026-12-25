// Build 1129: idle walkie-talkie must fully release Android audio after Talk.
// 1128 paused silent <audio> and stopped the iOS unlock buffer, but a crew channel
// that stays connected could still hold remoteTalking, keep the mic track live,
// leave remote WebRTC tracks enabled, and let the native 1.5s poll keep ducking
// Android Auto. The native WebView could also stay on a cached older page.
import { readFileSync } from 'node:fs';

const vj = readFileSync('public/voice.js', 'utf8').replace(/\r\n/g, '\n');
const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = readFileSync('public/sw.js', 'utf8').replace(/\r\n/g, '\n');
const main = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/MainActivity.java', 'utf8');
const voiceSvc = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/VoiceForegroundService.java', 'utf8');
const headless = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/HeadlessTrackerService.java', 'utf8');
const gradle = readFileSync('native-app/android/app/build.gradle', 'utf8');
const latest = JSON.parse(readFileSync('public/native-latest.json', 'utf8'));
let fails = 0;
const check = (ok, label) => { console.log((ok ? 'ok    ' : 'FAIL  ') + label); if (!ok) fails++; };

check(/var APP_BUILD = 1129;/.test(idx) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1129,
  'build is 1129 in the page and version.json');
check(/\{ b: 1129, t: 'Walkie-talkie fully releases truck audio'/.test(idx),
  'changelog tells drivers idle Talk now releases truck audio');

const start = vj.indexOf('export function voiceBackoffMs');
const end = vj.indexOf('// ── Module-level session state');
if (start < 0 || end < 0 || end < start) {
  console.log('FAIL  voice helpers not found');
  process.exit(1);
}
const helperSrc = vj.slice(start, end).replace(/export /g, '');
const helpers = {};
new Function('helpers', helperSrc + `
  helpers.shouldHoldCarAudio = shouldHoldCarAudio;
  helpers.shouldTreatRemoteTrackAsSpeech = shouldTreatRemoteTrackAsSpeech;
  helpers.shouldReleaseIdleMic = shouldReleaseIdleMic;
  helpers.shouldEnableRemotePlayback = shouldEnableRemotePlayback;
  helpers.shouldWakeLiveKitAudio = shouldWakeLiveKitAudio;
`)(helpers);

check(helpers.shouldTreatRemoteTrackAsSpeech({ muted: true, subscribed: true }) === false,
  'a muted subscribed remote track is not speech');
check(helpers.shouldTreatRemoteTrackAsSpeech({ muted: false, subscribed: true }) === true,
  'an unmuted subscribed remote track is live speech');
check(helpers.shouldTreatRemoteTrackAsSpeech({ muted: false, subscribed: false }) === false,
  'an unsubscribed track is not speech');
check(helpers.shouldHoldCarAudio({ remoteTalking: false, micOn: false, monitorTalking: false }) === false,
  'idle connected rooms still do not hold car-audio');

check(helpers.shouldReleaseIdleMic({ micOn: false }) === true,
  'releasing Talk releases the idle mic track');
check(helpers.shouldReleaseIdleMic({ micOn: true }) === false,
  'holding Talk keeps the mic track');

check(helpers.shouldEnableRemotePlayback({ micOn: false, remoteTalking: false, monitorTalking: false }) === false,
  'idle rooms disable remote WebRTC playback tracks');
check(helpers.shouldEnableRemotePlayback({ remoteTalking: true }) === true,
  'incoming speech re-enables remote playback tracks');
check(helpers.shouldEnableRemotePlayback({ micOn: true }) === true,
  'local Talk keeps playback enabled so a reply can be heard');

check(helpers.shouldWakeLiveKitAudio({ ios: false, userGesture: true, incomingSpeech: false, transmitting: false }) === false,
  'an idle Android tap does not wake LiveKit playback');
check(helpers.shouldWakeLiveKitAudio({ ios: false, userGesture: true, hearTap: true }) === true,
  'Android Tap to hear may still wake playback');
check(helpers.shouldWakeLiveKitAudio({ ios: true, userGesture: true }) === true,
  'an iPhone tap may still unlock playback');

check(/function _releaseIdleMic\(/.test(vj) && /shouldReleaseIdleMic\(/.test(vj),
  'PTT release calls the idle-mic helper');
check(/mediaStreamTrack\.stop\(/.test(vj) || /mst\.stop\(/.test(vj),
  'idle mic MediaStreamTracks are stopped, not just muted');
check(/TrackMuted[\s\S]{0,400}_syncCarAudio\(/.test(vj),
  'TrackMuted resyncs car-audio instead of leaving remoteTalking stuck');
check(/_setRemotePlaybackEnabled\(/.test(vj) && /shouldEnableRemotePlayback\(/.test(vj),
  'idle remote WebRTC tracks are disabled until someone talks');
check(/_glAudioCtx/.test(vj) && /_suspendIdleWebAudio/.test(vj),
  'idle Android also suspends the page AudioContext used by chimes');

const talkTap = idx.slice(idx.indexOf('function openTalkBar'), idx.indexOf('function openTalkBar') + 900);
check(/_isIOSVoice\(\)/.test(talkTap) && /unlockAudio/.test(talkTap),
  'opening the talk bar unlocks audio only on iOS');
check(/if \(window\._voiceModSync && window\._voiceModSync\.unlockAudio\) window\._voiceModSync\.unlockAudio\(\);/.test(idx) === false
  || /_isIOSVoice\(\) && window\._voiceModSync/.test(idx),
  'clip replay does not call unlockAudio on Android');

check(/GroundLinkNative/.test(sw) && /network-first|NETWORK_FIRST|nativeNav/.test(sw),
  'the native WebView service worker fetches the app page from the network first');
check(/GroundLinkNative/.test(main) && /version\.json/.test(main),
  'MainActivity reloads the WebView when a newer web build is live');

check(/setOnlyAlertOnce\(true\)/.test(voiceSvc) && /setSilent\(true\)/.test(voiceSvc),
  'the voice foreground notification is silent and alerts only once');
check(/setSound\(null,\s*null\)/.test(voiceSvc),
  'the voice notification channel has no sound');
check(/setOnlyAlertOnce\(true\)/.test(headless),
  'the background location notification alerts only once');
check(/if \(!active\) return;/.test(main) && /handler\.removeCallbacks\(poll\)/.test(main),
  'stopMediaMode still cancels the 1.5s car-audio poll');

check(/versionCode 50/.test(gradle) && /versionName "1.5.21"/.test(gradle),
  'Android version is 1.5.21 / 50');
check(latest.android === 50 && latest.androidVersion === '1.5.21'
  && latest.androidCar === 50 && latest.androidCarVersion === '1.5.21'
  && latest.ios === 85 && latest.iosVersion === '1.0.25',
  'native-latest offers Android 1.5.21 / 50 and keeps the iOS fields');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nall pass');
process.exit(fails ? 1 : 0);
