// Build 1118: Me and Crew rail buttons. Labels, one-tap locks, and pan release.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('aim button is labelled Me',
  /id="ss-locate"[^>]*>[\s\S]*?<span class="ss-lab">Me<\/span>/.test(src));
check('people button is labelled Crew',
  /id="ss-follow"[^>]*>[\s\S]*?<span class="ss-lab">Crew<\/span>/.test(src));
check('Me tap toggles follow-me instead of opening a hidden locate menu',
  /window\._ssLocate = function \(\) \{[\s\S]*var meOn = !!\(typeof followUid !== 'undefined' && followUid && followUid === userId\);/.test(src)
  && /if \(meOn\) \{[\s\S]*stopFollowing\(\)/.test(src));
check('Crew tap toggles crew follow instead of opening a Follow menu',
  /window\._ssFollowTap = function \(\) \{[\s\S]*if \(isGrp\(\)\) \{[\s\S]*_stopFitAll\(\)/.test(src)
  && /window\._fitAllTapped\(\);/.test(src));
check('rail lock state is synced onto both buttons',
  /loc\.classList\.toggle\('on', me\);/.test(src)
  && /fol\.classList\.toggle\('on', grp\);/.test(src));
check('manual pan still releases crew follow',
  /try \{ if \(typeof _stopFitAll === 'function'\) _stopFitAll\(\); \} catch \(e\) \{\}/.test(src)
  || /_stopFitAll\(\);/.test(src));
check('Follow my picks stays reachable from the crew sheet',
  /onclick="window\._gfOpenPicker\(\)">Picks<\/button>/.test(src));
check('Me and Crew expose pressed state',
  /id="ss-locate"[^>]*aria-pressed="false"/.test(src)
  && /id="ss-follow"[^>]*aria-pressed="false"/.test(src));

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
