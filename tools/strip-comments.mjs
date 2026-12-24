// Comment strippers used by the production build. Source files keep their comments;
// phones download the stripped copies.
//
// JS stripping is conservative: it understands strings, template literals, and regex
// literals so a `//` inside a URL or a pattern is left alone.

export function stripCss(s) {
  return String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

export function stripHtmlComments(s) {
  return String(s || '').replace(/<!--[\s\S]*?-->/g, '');
}

function isRegexContext(prev) {
  if (!prev) return true;
  return /[=(:,\[!&|?{};~^%+\-*<]$/.test(prev) || /\b(return|case|throw|typeof|void|delete|new|in|of|instanceof)$/.test(prev);
}

export function stripJs(src) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  let prev = '';
  const n = s.length;
  while (i < n) {
    const c = s[i];
    const d = s[i + 1];

    if (c === '/' && d === '/') {
      i += 2;
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      out += c; i++;
      while (i < n) {
        out += s[i];
        if (s[i] === '\\') { i++; if (i < n) { out += s[i]; i++; } continue; }
        if (s[i] === q) { i++; break; }
        i++;
      }
      prev = q;
      continue;
    }
    if (c === '`') {
      out += c; i++;
      while (i < n) {
        if (s[i] === '\\') { out += s[i] + (s[i + 1] || ''); i += 2; continue; }
        if (s[i] === '`') { out += '`'; i++; break; }
        if (s[i] === '$' && s[i + 1] === '{') {
          out += '${'; i += 2;
          let depth = 1;
          const start = i;
          while (i < n && depth) {
            if (s[i] === '{') depth++;
            else if (s[i] === '}') depth--;
            if (depth) i++;
            else break;
          }
          out += stripJs(s.slice(start, i)) + '}';
          if (i < n && s[i] === '}') i++;
          continue;
        }
        out += s[i]; i++;
      }
      prev = '`';
      continue;
    }
    if (c === '/' && isRegexContext(prev)) {
      out += c; i++;
      let inClass = false;
      while (i < n) {
        const ch = s[i];
        out += ch; i++;
        if (ch === '\\') { if (i < n) { out += s[i]; i++; } continue; }
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) break;
      }
      while (i < n && /[a-z]/i.test(s[i])) { out += s[i]; i++; }
      prev = '/';
      continue;
    }
    out += c;
    if (!/\s/.test(c)) prev = c;
    else if (c === '\n') prev = prev; // keep last non-space across newlines
    i++;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

export function stripIndexHtml(html) {
  let s = String(html || '');
  s = s.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi, (_, attrs, css) => `<style${attrs}>${stripCss(css)}</style>`);
  s = s.replace(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi, (full, attrs, body) => {
    if (/\ssrc\s*=/.test(attrs || '')) return full;
    return `<script${attrs || ''}>${stripJs(body)}</script>`;
  });
  s = stripHtmlComments(s);
  return s.replace(/\n{3,}/g, '\n\n');
}
