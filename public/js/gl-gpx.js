/* GroundLink GPX 1.1 export.
   Pure generator: no DOM, no Firebase, no localStorage. The page feeds it the
   four libraries GroundLink already keeps, and gets back Garmin-readable XML. */
(function (root) {
  var GPX_NS = 'http://www.topografix.com/GPX/1/1';
  var WPT_NAME_MAX = 30;
  var TRK_NAME_MAX = 40;

  var GARMIN_SYM = {
    'Waypoint': 'Waypoint',
    'Urgent': 'Flag, Red',
    'Hazard': 'Skull and Crossbones',
    'Boundary': 'Flag, Blue',
    'Vehicle': 'Truck',
    'Parking': 'Parking Area',
    'Gate': 'Flag, Green',
    'Photo': 'Flag, Blue',
    'Deer Stand': 'Hunting Area',
    'Ground Blind': 'Hunting Area',
    'Trail Camera': 'Hunting Area',
    'Game Trail': 'Deer',
    'Deer': 'Deer',
    'Hog': 'Hunting Area',
    'Gobbler': 'Hunting Area',
    'Bear': 'Hunting Area',
    'Duck': 'Hunting Area',
    'Dove': 'Hunting Area',
    'Feeder': 'Hunting Area',
    'Food Plot': 'Hunting Area',
    'Scrape': 'Deer',
    'Rub': 'Deer',
    'Bedding': 'Deer',
    'Harvest': 'Deer',
    'Blood Trail': 'Deer',
    'Shooting Lane': 'Hunting Area',
    'Fishing Spot': 'Fishing Area',
    'Boat Ramp': 'Boat Ramp',
    'Dock': 'Boat Ramp',
    'Brush Pile': 'Fishing Area',
    'Structure': 'Fishing Area',
    'Catch': 'Fish',
    'Honey Hole': 'Fishing Area',
    'Camp': 'Campground',
    'Trailhead': 'Trail Head',
    'Water': 'Water Source',
    'Overlook': 'Scenic Area',
    'Cave': 'Cave',
    'Firewood': 'Campground',
    'Mushrooms': 'Flag, Green',
    'Property Corner': 'Flag, Blue',
    'Equipment': 'Truck',
    'Well': 'Water Source',
    'Repair': 'Flag, Blue',
    'Trap': 'Hunting Area',
    'No Trespassing': 'Skull and Crossbones',
    'Home': 'Residence',
    'Meeting Point': 'Flag, Blue',
    'Pet': 'Flag, Green',
    'Picnic': 'Picnic Area',
    'First Aid': 'Medical Facility',
    'Rally Point': 'Flag, Red',
    'Custom': 'Pin, Blue'
  };

  function isFiniteNumber(n) {
    return typeof n === 'number' && isFinite(n);
  }

  function toNumber(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') {
      var n = Number(v);
      return n;
    }
    return NaN;
  }

  function validLatLon(lat, lon) {
    lat = toNumber(lat);
    lon = toNumber(lon);
    if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat: lat, lon: lon };
  }

  function fmtCoord(n) {
    var s = Number(n).toFixed(7);
    s = s.replace(/\.?0+$/, '');
    if (s === '-0') s = '0';
    return s;
  }

  function fmtEle(n) {
    n = toNumber(n);
    if (!isFiniteNumber(n)) return null;
    var s = n.toFixed(2).replace(/\.?0+$/, '');
    if (s === '-0') s = '0';
    return s;
  }

  function stripInvalidXml(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, ' ');
  }

  function escapeXml(s) {
    return stripInvalidXml(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function cleanName(s, fallback, max) {
    var t = String(s == null ? '' : s)
      .replace(/[\u0000-\u001F\u007F\uFFFE\uFFFF]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t) t = fallback || 'Waypoint';
    max = max || WPT_NAME_MAX;
    if (t.length > max) t = t.slice(0, max).replace(/\s+$/, '');
    return t || fallback || 'Waypoint';
  }

  function notesOf(obj) {
    if (!obj) return '';
    var keys = ['notes', 'note', 'desc', 'cmt', 'comment', 'comments'];
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v != null && String(v).trim()) return String(v).trim();
    }
    return '';
  }

  function timeMs(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'string' && /[T-]/.test(v)) {
      var p = Date.parse(v);
      return isFinite(p) ? p : 0;
    }
    var n = toNumber(v);
    if (!isFiniteNumber(n) || n <= 0) return 0;
    if (n < 1e12) n *= 1000;
    return n;
  }

  function isoUtc(v) {
    var ms = timeMs(v);
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function garminSym(cat) {
    var c = String(cat || '').trim();
    return GARMIN_SYM[c] || 'Waypoint';
  }

  function asList(src) {
    if (!src) return [];
    if (Array.isArray(src)) return src.filter(Boolean);
    if (typeof src === 'object') {
      return Object.keys(src).map(function (k) {
        var v = src[k];
        if (!v || typeof v !== 'object') return null;
        if (v.pid == null && v.id == null) {
          var copy = {};
          for (var p in v) if (Object.prototype.hasOwnProperty.call(v, p)) copy[p] = v[p];
          copy.pid = k;
          copy.id = k;
          return copy;
        }
        return v;
      }).filter(Boolean);
    }
    return [];
  }

  function pinLatLon(p) {
    if (!p) return null;
    var lon = p.lon != null ? p.lon : p.lng;
    return validLatLon(p.lat, lon);
  }

  function trackPoints(pts) {
    var out = [];
    if (!Array.isArray(pts)) return out;
    for (var i = 0; i < pts.length; i++) {
      var pt = pts[i];
      if (!pt) continue;
      var ll = null;
      if (Array.isArray(pt) && pt.length >= 2) {
        // Drawn roads store [lng, lat].
        ll = validLatLon(pt[1], pt[0]);
        if (ll) out.push({ lat: ll.lat, lon: ll.lon, ele: null, time: 0 });
        continue;
      }
      var lon = pt.lon != null ? pt.lon : pt.lng;
      ll = validLatLon(pt.lat, lon);
      if (!ll) continue;
      var ele = pt.ele != null ? pt.ele : (pt.alt != null ? pt.alt : pt.elevation);
      out.push({
        lat: ll.lat,
        lon: ll.lon,
        ele: fmtEle(ele),
        time: pt.time != null ? pt.time : (pt.t != null ? pt.t : pt.ts)
      });
    }
    return out;
  }

  function pinExportable(p) {
    return !!pinLatLon(p);
  }

  function trackExportable(t) {
    return trackPoints(t && t.pts).length >= 2;
  }

  function roadExportable(r) {
    return trackPoints(r && r.pts).length >= 2;
  }

  function countExportable(data) {
    data = data || {};
    var personal = asList(data.personalPins).filter(pinExportable).length;
    var crew = asList(data.crewPins).filter(pinExportable).length;
    var tracks = asList(data.tracks).filter(trackExportable).length;
    var roads = asList(data.roads).filter(roadExportable).length;
    return {
      personalPins: personal,
      crewPins: crew,
      tracks: tracks,
      roads: roads,
      total: personal + crew + tracks + roads
    };
  }

  function includeOn(opts, key) {
    if (!opts || !opts.include) return true;
    return opts.include[key] !== false;
  }

  function wptXml(pin, kind) {
    var ll = pinLatLon(pin);
    if (!ll) return '';
    var cat = String(pin.cat || pin.type || '').trim();
    var fallback = kind === 'crew' ? (cat || 'Crew pin') : (cat || 'Waypoint');
    var name = cleanName(pin.label || pin.name || pin.n, fallback, WPT_NAME_MAX);
    var notes = notesOf(pin);
    var when = isoUtc(pin.savedAt || pin.ts || pin.time || pin.t);
    var type = cat || (kind === 'crew' ? 'Crew pin' : 'Waypoint');
    var xml = '  <wpt lat="' + fmtCoord(ll.lat) + '" lon="' + fmtCoord(ll.lon) + '">\n';
    if (when) xml += '    <time>' + when + '</time>\n';
    xml += '    <name>' + escapeXml(name) + '</name>\n';
    if (notes) {
      xml += '    <cmt>' + escapeXml(notes) + '</cmt>\n';
      xml += '    <desc>' + escapeXml(notes) + '</desc>\n';
    }
    xml += '    <sym>' + escapeXml(garminSym(cat)) + '</sym>\n';
    xml += '    <type>' + escapeXml(type) + '</type>\n';
    xml += '  </wpt>\n';
    return xml;
  }

  function trkXml(item, kind) {
    var pts = trackPoints(item && item.pts);
    if (pts.length < 2) return '';
    var fallback = kind === 'road' ? 'Road' : 'Track';
    var name = cleanName(item.name || item.n || item.label, fallback, TRK_NAME_MAX);
    var type = kind === 'road' ? 'Road' : 'Track';
    var xml = '  <trk>\n';
    xml += '    <name>' + escapeXml(name) + '</name>\n';
    xml += '    <type>' + type + '</type>\n';
    xml += '    <trkseg>\n';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      xml += '      <trkpt lat="' + fmtCoord(p.lat) + '" lon="' + fmtCoord(p.lon) + '">';
      var inner = '';
      if (p.ele != null) inner += '<ele>' + p.ele + '</ele>';
      var when = isoUtc(p.time);
      if (when) inner += '<time>' + when + '</time>';
      if (inner) xml += inner + '</trkpt>\n';
      else xml += '</trkpt>\n';
    }
    xml += '    </trkseg>\n';
    xml += '  </trk>\n';
    return xml;
  }

  function filenameFor(when) {
    var d = when ? new Date(timeMs(when) || Date.now()) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var y = d.getUTCFullYear();
    var m = String(d.getUTCMonth() + 1).padStart(2, '0');
    var day = String(d.getUTCDate()).padStart(2, '0');
    var hh = String(d.getUTCHours()).padStart(2, '0');
    var mm = String(d.getUTCMinutes()).padStart(2, '0');
    return 'GroundLink-' + y + '-' + m + '-' + day + '-' + hh + mm + '.gpx';
  }

  function generateGpx(data, opts) {
    data = data || {};
    opts = opts || {};
    var counts = { personalPins: 0, crewPins: 0, tracks: 0, roads: 0, waypoints: 0, tracksOut: 0 };
    var body = '';
    var i, list;

    if (includeOn(opts, 'personalPins')) {
      list = asList(data.personalPins);
      for (i = 0; i < list.length; i++) {
        var w = wptXml(list[i], 'personal');
        if (!w) continue;
        body += w;
        counts.personalPins++;
        counts.waypoints++;
      }
    }
    if (includeOn(opts, 'crewPins')) {
      list = asList(data.crewPins);
      for (i = 0; i < list.length; i++) {
        var c = wptXml(list[i], 'crew');
        if (!c) continue;
        body += c;
        counts.crewPins++;
        counts.waypoints++;
      }
    }
    if (includeOn(opts, 'tracks')) {
      list = asList(data.tracks);
      for (i = 0; i < list.length; i++) {
        var t = trkXml(list[i], 'track');
        if (!t) continue;
        body += t;
        counts.tracks++;
        counts.tracksOut++;
      }
    }
    if (includeOn(opts, 'roads')) {
      list = asList(data.roads);
      for (i = 0; i < list.length; i++) {
        var r = trkXml(list[i], 'road');
        if (!r) continue;
        body += r;
        counts.roads++;
        counts.tracksOut++;
      }
    }

    var stamp = isoUtc(opts.time || Date.now()) || isoUtc(Date.now());
    var title = cleanName(opts.name, 'GroundLink export', 60);
    var creator = cleanName(opts.creator, 'GroundLink', 40);
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<gpx version="1.1" creator="' + escapeXml(creator) + '"\n' +
      '  xmlns="' + GPX_NS + '"\n' +
      '  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n' +
      '  xsi:schemaLocation="' + GPX_NS + ' ' + GPX_NS + '/gpx.xsd">\n' +
      '  <metadata>\n' +
      '    <name>' + escapeXml(title) + '</name>\n' +
      '    <time>' + stamp + '</time>\n' +
      '  </metadata>\n' +
      body +
      '</gpx>\n';

    counts.total = counts.waypoints + counts.tracksOut;
    return {
      xml: xml,
      filename: filenameFor(opts.time),
      counts: counts,
      total: counts.total
    };
  }

  var api = {
    GPX_NS: GPX_NS,
    escapeXml: escapeXml,
    cleanName: cleanName,
    validLatLon: validLatLon,
    isoUtc: isoUtc,
    garminSym: garminSym,
    countExportable: countExportable,
    generateGpx: generateGpx,
    filenameFor: filenameFor
  };

  root.GLGpx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
