// Build 1126: Android home-screen walkie-talkie widget — bridge, deep links, and
// the page wiring that opens the crew talk bar from a widget tap.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const manifest = readFileSync('native-app/android/app/src/main/AndroidManifest.xml', 'utf8');
const main = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/MainActivity.java', 'utf8');
const gradle = readFileSync('native-app/android/app/build.gradle', 'utf8');
const provider = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/WalkieWidgetProvider.java', 'utf8');
const store = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/WalkieWidgetStore.java', 'utf8');
const layout = readFileSync('native-app/android/app/src/main/res/layout/widget_walkie.xml', 'utf8');
const info = readFileSync('native-app/android/app/src/main/res/xml/widget_walkie_info.xml', 'utf8');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('build is 1128 in the page and version.json',
  /var APP_BUILD = 1128;/.test(src) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1128);

check('Android version is 1.5.20 / 49',
  /versionCode 49/.test(gradle) && /versionName "1.5.20"/.test(gradle));

check('widget provider, preview, and description are declared',
  /WalkieWidgetProvider/.test(manifest)
  && /android:label="@string\/widget_walkie_name"/.test(manifest)
  && /widget_walkie_info/.test(manifest)
  && /previewLayout="@layout\/widget_walkie"/.test(info)
  && /updatePeriodMillis="0"/.test(info)
  && /resizeMode="horizontal\|vertical"/.test(info));

check('widget layout has TALK, History, Map, and Crew',
  /TALK/.test(layout) && /History/.test(layout) && /Map/.test(layout) && /Crew/.test(layout)
  && /widget_talk/.test(layout) && /widget_history/.test(layout));

check('native bridge and intent capture are wired in MainActivity',
  /addJavascriptInterface\(new WalkieWidgetBridge\(this\), "GLWidget"\)/.test(main)
  && /WalkieWidgetStore.captureIntent/.test(main)
  && /onNewIntent/.test(main)
  && /_glWidgetHandle/.test(main)
  && /nativeVersion\(\) \{ return 24; \}/.test(main));

check('widget taps launch talk, history, map, and crew',
  /pending\(context, "talk"/.test(provider)
  && /pending\(context, "history"/.test(provider)
  && /pending\(context, "map"/.test(provider)
  && /pending\(context, "crew"/.test(provider));

check('custom scheme groundlink://widget is registered',
  /android:scheme="groundlink" android:host="widget"/.test(manifest)
  && /groundlink:/.test(src));

check('page syncs crew and talk state to GLWidget',
  /window\._widgetSync = function/.test(src)
  && /GLWidget.setState/.test(src)
  && /Ready to talk/.test(src)
  && /Open GroundLink to pick a crew/.test(src));

check('Talk from the widget opens the crew channel with the bar showing',
  /function openTalkBar/.test(src)
  && /listen: true/.test(src)
  && /show: true/.test(src)
  && /gv_' \+ crewKey \+ '_ALL/.test(src));

check('widget action survives a crew-switch reload',
  /peekAction/.test(src) && /clearAction/.test(src)
  && /_switchToRoom\(crew/.test(src)
  && /pending action stays until the room is open/.test(src));

check('History from the widget opens the voice log',
  /action === 'history'/.test(src) && /_openVoiceLog/.test(src));

{
  const copies = [];
  const window = {
    GLWidget: {
      setState: (s) => copies.push(JSON.parse(s)),
      peekAction: () => '',
      clearAction: () => {},
    },
    _voiceModSync: { currentRoom: () => 'gv_fordy_ALL' },
    _imTalking: false,
    _voiceClips: [{ uid: 'gary', name: 'Gary', ts: Date.now() - 120000 }],
    _widgetSig: '',
  };
  const groupName = 'fordy';
  const userId = 'jace';
  const getSavedSession = () => ({ group: 'fordy', uid: 'jace' });
  const _prettyGroup = (k) => (k === 'fordy' ? 'Fordy Crew' : k);
  const _vlogAgo = () => '2m ago';
  const _vlogMissed = () => [];
  const block = src.slice(src.indexOf('(function widgetWalkie()'), src.indexOf('// 1055/1056: SHARED PINS.'));
  new Function('window', 'groupName', 'userId', 'getSavedSession', '_prettyGroup', '_vlogAgo', '_vlogMissed',
    'localStorage', 'document', 'setInterval', 'setTimeout',
    block + '\nwindow._widgetSync();'
  )(window, groupName, userId, getSavedSession, _prettyGroup, _vlogAgo, _vlogMissed,
    { getItem: () => null, setItem() {} },
    { addEventListener() {}, hidden: false },
    () => 0, () => 0);
  check('sync writes the active crew name and live talk status',
    copies.length === 1
    && copies[0].crewKey === 'fordy'
    && copies[0].crewName === 'Fordy Crew'
    && copies[0].live === true
    && copies[0].status === 'Live · hold TALK');
}

{
  const opened = [];
  const window = {
    GLWidget: {
      setState() {},
      peekAction: () => '{"action":"talk","crew":"fordy"}',
      clearAction: () => { window._cleared = true; },
    },
    VOICE_CONFIG: { livekitUrl: 'wss://x', tokenEndpoint: 'https://x' },
    _voiceMod: () => Promise.resolve({
      unlockAudio() {},
      openVoice: (opts) => opened.push(opts),
    }),
    _voiceModSync: { unlockAudio() {}, currentRoom: () => null },
    _updateChannelBtn() {},
    _inOpenChannel: false,
  };
  const groupName = 'fordy';
  const userId = 'jace';
  const userName = 'Jace';
  const getSavedSession = () => ({ group: 'fordy', uid: 'jace' });
  const _prettyGroup = () => 'Fordy Crew';
  const localStorage = { store: {}, getItem(k) { return this.store[k] || null; }, setItem(k, v) { this.store[k] = String(v); } };
  const block = src.slice(src.indexOf('(function widgetWalkie()'), src.indexOf('// 1055/1056: SHARED PINS.'));
  const run = new Function('window', 'groupName', 'userId', 'userName', 'getSavedSession', '_prettyGroup',
    'localStorage', 'document', 'setInterval', 'setTimeout', 'toast',
    block + '\nreturn window._glWidgetHandle;'
  )(window, groupName, userId, userName, getSavedSession, _prettyGroup,
    localStorage, { addEventListener() {}, hidden: false }, () => 0, () => 0, () => {});
  run();
  await new Promise((r) => setTimeout(r, 20));
  check('Talk tap opens the crew walkie bar with show:true',
    opened.length === 1
    && opened[0].room === 'gv_fordy_ALL'
    && opened[0].show === true
    && opened[0].listen === true
    && window._cleared === true);
}

if (fail) {
  console.error(fail + ' failed');
  process.exit(1);
}
