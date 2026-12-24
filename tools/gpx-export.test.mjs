// GPX 1.1 generator: personal pins, crew pins, saved tracks, drawn roads,
// XML escaping, invalid coordinates, empty inputs, timestamps, elevation,
// and Garmin-readable structure.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const gpx = require('../public/js/gl-gpx.js');

let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

function parseXml(xml) {
  const py = spawnSync('python3', ['-c',
    'import sys, xml.etree.ElementTree as ET\n' +
    'xml = sys.stdin.read()\n' +
    'root = ET.fromstring(xml)\n' +
    'print(root.tag)\n'
  ], { input: xml, encoding: 'utf8' });
  return py.status === 0;
}

const WHEN = Date.UTC(2026, 2, 24, 12, 20, 0);

// ── empty / missing ────────────────────────────────────────────────────────
{
  const empty = gpx.generateGpx({}, { time: WHEN });
  check('empty input still writes a GPX 1.1 document',
    empty.xml.includes('xmlns="http://www.topografix.com/GPX/1/1"')
    && empty.xml.includes('version="1.1"')
    && empty.xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')
    && empty.total === 0);
  check('empty GPX is well-formed XML', parseXml(empty.xml));
  check('countExportable of empty libraries is zero',
    gpx.countExportable({}).total === 0);
  const none = gpx.generateGpx(null, { include: { personalPins: false, crewPins: false, tracks: false, roads: false } });
  check('null data does not throw and exports nothing', none.total === 0 && parseXml(none.xml));
}

// ── personal + crew waypoints ──────────────────────────────────────────────
{
  const personal = [{
    pid: 'mypin_1', lat: 30.4412345, lng: -84.9123456,
    cat: 'Deer Stand', label: 'North stand', notes: 'Oak ridge & ladder',
    savedAt: WHEN
  }];
  const crew = {
    pinA: { lat: 30.45, lng: -84.91, cat: 'Gate', label: 'Back gate', name: 'Jace', ts: WHEN }
  };
  const out = gpx.generateGpx({ personalPins: personal, crewPins: crew }, { time: WHEN });
  check('personal pin becomes a waypoint with name, notes, time, type, and Garmin symbol',
    /<wpt lat="30\.4412345" lon="-84\.9123456">/.test(out.xml)
    && out.xml.includes('<name>North stand</name>')
    && out.xml.includes('<cmt>Oak ridge &amp; ladder</cmt>')
    && out.xml.includes('<desc>Oak ridge &amp; ladder</desc>')
    && out.xml.includes('<time>2026-03-24T12:20:00Z</time>')
    && out.xml.includes('<sym>Hunting Area</sym>')
    && out.xml.includes('<type>Deer Stand</type>'));
  check('crew pin from a Firebase object map becomes a waypoint',
    out.xml.includes('<name>Back gate</name>')
    && out.xml.includes('<sym>Flag, Green</sym>')
    && out.xml.includes('<type>Gate</type>'));
  check('both pin libraries count toward waypoints',
    out.counts.personalPins === 1 && out.counts.crewPins === 1 && out.counts.waypoints === 2);
  check('waypoint GPX is well-formed', parseXml(out.xml));
}

// ── tracks + roads ─────────────────────────────────────────────────────────
{
  const tracks = [{
    id: 't1', name: 'Morning loop', ts: WHEN,
    pts: [
      { lat: 30.44, lng: -84.91, alt: 42.5, t: WHEN },
      { lat: 30.441, lng: -84.911, alt: 43, t: WHEN + 60000 },
      { lat: NaN, lng: -84.91, alt: 1, t: WHEN },
      { lat: 30.442, lng: -84.912 }
    ]
  }];
  const roads = {
    rd1: { n: 'Back gate road', pts: [[-84.91, 30.44], [-84.912, 30.442], ['x', 1]], ts: WHEN }
  };
  const out = gpx.generateGpx({ tracks, roads }, { time: WHEN });
  check('saved track writes trk/name/type/trkseg/trkpt with elevation and time',
    out.xml.includes('<name>Morning loop</name>')
    && out.xml.includes('<type>Track</type>')
    && out.xml.includes('<trkseg>')
    && /<trkpt lat="30\.44" lon="-84\.91"><ele>42\.5<\/ele><time>2026-03-24T12:20:00Z<\/time><\/trkpt>/.test(out.xml)
    && out.xml.includes('<trkpt lat="30.442" lon="-84.912"></trkpt>'));
  check('invalid track points are skipped and a 3-point valid line remains',
    (out.xml.match(/<trkpt /g) || []).length === 5);
  check('drawn road [lng,lat] pairs become a Road track',
    out.xml.includes('<name>Back gate road</name>')
    && out.xml.includes('<type>Road</type>')
    && out.xml.includes('<trkpt lat="30.44" lon="-84.91"></trkpt>')
    && out.xml.includes('<trkpt lat="30.442" lon="-84.912"></trkpt>'));
  check('tracks and roads count separately',
    out.counts.tracks === 1 && out.counts.roads === 1 && out.counts.tracksOut === 2);
  check('track GPX is well-formed', parseXml(out.xml));
}

// ── escaping, names, invalid coords ────────────────────────────────────────
{
  check('escapeXml covers the five XML special characters',
    gpx.escapeXml(`A&B <C> "D" 'E'`) === 'A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;');
  const nasty = gpx.generateGpx({
    personalPins: [{
      lat: 30.1, lng: -84.1,
      label: 'Stand <north> & "blind"',
      notes: "Jace's note <keep>",
      cat: 'Waypoint'
    }]
  }, { time: WHEN, name: 'Crew & family' });
  check('waypoint names and notes are XML-escaped',
    nasty.xml.includes('<name>Stand &lt;north&gt; &amp; &quot;blind&quot;</name>')
    && nasty.xml.includes('<cmt>Jace&apos;s note &lt;keep&gt;</cmt>')
    && nasty.xml.includes('<name>Crew &amp; family</name>'));
  check('escaped document is well-formed XML', parseXml(nasty.xml));

  const long = 'A'.repeat(80);
  check('Garmin waypoint names are trimmed to 30 characters',
    gpx.cleanName(long, 'Waypoint', 30).length === 30);
  check('control characters are stripped from names',
    gpx.cleanName('Oak\u0000Stand\nNorth', 'Waypoint', 30) === 'Oak Stand North');

  const bad = gpx.generateGpx({
    personalPins: [
      { lat: 91, lng: 0, label: 'too far north' },
      { lat: 30, lng: 181, label: 'too far east' },
      { lat: 'nope', lng: -84, label: 'not a number' },
      { lat: Infinity, lng: -84, label: 'infinite' },
      { lat: 30.2, lng: -84.2, label: 'good pin' }
    ],
    tracks: [
      { name: 'one point', pts: [{ lat: 30, lng: -84 }] },
      { name: 'empty', pts: [] },
      { name: 'ok', pts: [{ lat: 30, lng: -84 }, { lat: 30.1, lng: -84.1 }] }
    ],
    roads: [{ n: 'short', pts: [[-84, 30]] }]
  }, { time: WHEN });
  check('invalid or non-finite coordinates are skipped',
    bad.counts.personalPins === 1 && bad.xml.includes('<name>good pin</name>')
    && !bad.xml.includes('too far north') && !bad.xml.includes('infinite'));
  check('empty segments and one-point tracks/roads are skipped',
    bad.counts.tracks === 1 && bad.counts.roads === 0
    && bad.xml.includes('<name>ok</name>') && !bad.xml.includes('one point'));
}

// ── include flags, timestamps, elevation, structure ────────────────────────
{
  const data = {
    personalPins: [{ lat: 30, lng: -84, label: 'Mine', cat: 'Home', savedAt: WHEN / 1000 }],
    crewPins: [{ lat: 30.1, lng: -84.1, label: 'Crew', cat: 'Camp', ts: WHEN }],
    tracks: [{ name: 'Walk', pts: [{ lat: 30, lng: -84, alt: 10 }, { lat: 30.01, lng: -84.01 }] }],
    roads: [{ n: 'Lane', pts: [[-84, 30], [-84.01, 30.01]] }]
  };
  const onlyPins = gpx.generateGpx(data, {
    time: WHEN,
    include: { personalPins: true, crewPins: false, tracks: false, roads: false }
  });
  check('include flags export only the chosen libraries',
    onlyPins.counts.personalPins === 1 && onlyPins.counts.crewPins === 0
    && onlyPins.counts.tracks === 0 && onlyPins.counts.roads === 0
    && onlyPins.xml.includes('<name>Mine</name>')
    && !onlyPins.xml.includes('<name>Crew</name>')
    && !onlyPins.xml.includes('<trk>'));
  check('unix-second timestamps become ISO-8601 UTC',
    onlyPins.xml.includes('<time>2026-03-24T12:20:00Z</time>'));
  check('Home pins use the Garmin Residence symbol',
    onlyPins.xml.includes('<sym>Residence</sym>'));

  const all = gpx.generateGpx(data, { time: WHEN });
  check('Garmin GPX 1.1 root uses the Topografix namespace and UTF-8 header',
    all.xml.includes('<?xml version="1.0" encoding="UTF-8"?>')
    && all.xml.includes('<gpx version="1.1" creator="GroundLink"')
    && all.xml.includes('xmlns="http://www.topografix.com/GPX/1/1"'));
  check('metadata carries a name and UTC time',
    all.xml.includes('<metadata>') && all.xml.includes('<name>GroundLink export</name>'));
  check('full export of all four libraries is well-formed', parseXml(all.xml) && all.total === 4);
  check('filename is a dated .gpx', all.filename === 'GroundLink-2026-03-24-1220.gpx');
  check('isoUtc rejects missing times', gpx.isoUtc(0) === '' && gpx.isoUtc(null) === '');
  check('validLatLon accepts numeric strings and rejects out of range',
    gpx.validLatLon('30.5', '-84.2').lat === 30.5
    && gpx.validLatLon(30, 200) === null);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
