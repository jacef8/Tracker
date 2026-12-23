// Strip comments from extracted CSS/JS and write hashed copies for immutable caching.
// index.html stays the source of truth for the inline app; this only packages the
// split assets. Railway still starts with `npm start` → server.js.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

function stripCss(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n');
}
function stripJs(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
function hash(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

mkdirSync('public/dist', { recursive: true });
const manifest = {};
for (const [src, kind] of [['public/css/app.css', 'css'], ['public/js/gl-honesty.js', 'js']]) {
  if (!existsSync(src)) continue;
  const raw = readFileSync(src, 'utf8');
  const out = kind === 'css' ? stripCss(raw) : stripJs(raw);
  const h = hash(out);
  const dest = `public/dist/${kind === 'css' ? 'app' : 'gl-honesty'}.${h}.${kind}`;
  writeFileSync(dest, out);
  manifest[src] = '/' + dest.replace(/^public\//, '');
}
writeFileSync('public/dist/manifest.json', JSON.stringify(manifest, null, 2));
console.log(manifest);
