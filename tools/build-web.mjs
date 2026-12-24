// Production packaging for GroundLink.
// Source files stay readable. Phones get comment-stripped, hashed, precompressed copies.
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants as zc } from 'node:zlib';
import { stripCss, stripJs, stripIndexHtml } from './strip-comments.mjs';

function hash(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

function writeCompressed(dest, buf) {
  writeFileSync(dest, buf);
  writeFileSync(dest + '.br', brotliCompressSync(buf, {
    params: { [zc.BROTLI_PARAM_QUALITY]: 11 }
  }));
  writeFileSync(dest + '.gz', gzipSync(buf, { level: 9 }));
}

function sizeOf(p) {
  try { return statSync(p).size; } catch { return 0; }
}

mkdirSync('public/dist', { recursive: true });
const manifest = {};
const report = { before: {}, after: {} };

for (const [src, kind] of [['public/css/app.css', 'css'], ['public/js/gl-honesty.js', 'js'], ['public/js/gl-gpx.js', 'js'], ['public/voice.js', 'js']]) {
  if (!existsSync(src)) continue;
  const raw = readFileSync(src, 'utf8');
  const out = kind === 'css' ? stripCss(raw) : stripJs(raw);
  const h = hash(out);
  const base = src.split('/').pop().replace(/\.(css|js)$/, '');
  const dest = `public/dist/${base}.${h}.${kind}`;
  writeCompressed(dest, out);
  manifest[src] = '/' + dest.replace(/^public\//, '');
  report.before[src] = { raw: Buffer.byteLength(raw) };
  report.after[src] = { raw: Buffer.byteLength(out), file: dest };
}

const indexRaw = readFileSync('public/index.html', 'utf8');
let indexOut = stripIndexHtml(indexRaw);
if (manifest['public/css/app.css']) {
  indexOut = indexOut.replace(/\/css\/app\.css\?v=\d+/g, manifest['public/css/app.css']);
}
if (manifest['public/js/gl-honesty.js']) {
  indexOut = indexOut.replace(/\/js\/gl-honesty\.js\?v=\d+/g, manifest['public/js/gl-honesty.js']);
}
if (manifest['public/js/gl-gpx.js']) {
  indexOut = indexOut.replace(/\/js\/gl-gpx\.js\?v=\d+/g, manifest['public/js/gl-gpx.js']);
}
writeCompressed('public/dist/index.html', indexOut);
report.before['public/index.html'] = {
  raw: Buffer.byteLength(indexRaw),
  br: existsSync('public/dist/index.html.br') ? null : null
};
report.after['public/index.html'] = {
  raw: Buffer.byteLength(indexOut),
  br: sizeOf('public/dist/index.html.br'),
  gz: sizeOf('public/dist/index.html.gz')
};

for (const geo of ['public/liberty_parcels.geojson', 'public/liberty_govland.geojson']) {
  if (!existsSync(geo)) continue;
  const raw = readFileSync(geo);
  const name = geo.split('/').pop();
  writeCompressed('public/dist/' + name, raw);
  report.before[geo] = { raw: raw.length };
  report.after[geo] = { raw: raw.length, br: sizeOf('public/dist/' + name + '.br'), gz: sizeOf('public/dist/' + name + '.gz') };
}

if (existsSync('public/sw.js')) {
  const sw = stripJs(readFileSync('public/sw.js', 'utf8'));
  writeCompressed('public/dist/sw.js', sw);
}

writeFileSync('public/dist/manifest.json', JSON.stringify(manifest, null, 2));
writeFileSync('public/dist/size-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ manifest, report }, null, 2));
