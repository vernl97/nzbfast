// Strict-CSP hygiene gate (`node web/csp_hygiene_test.js`).
//
// The dashboard, wall and login shells ship under a policy that forbids
// inline <style> and <script> and inline event/style attributes. All
// behaviour and presentation lives in web/assets/. This test walks the
// three HTML shells and every JS module under web/assets/ and fails if any
// of that leaks back in.
//
// HTML shells:
//   - zero <style> tags
//   - every <script> has src="/assets/..." and an empty body
//   - zero inline on*= handlers and zero style= attributes
//   - every /assets/... href/src referenced exists on disk under web/
//
// JS modules:
//   - pass `node --check`
//   - zero .innerHTML / .outerHTML / insertAdjacentHTML / .cssText
//   - zero eval( / new Function(
//   - zero inline on*= attributes inside HTML template literals
//
// Comments are stripped before the JS checks (the headers legitimately
// mention ".innerHTML" when promising not to use it), and template
// interpolations are skipped so `${el.onclick = fn}` is not mistaken for
// an HTML attribute.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const WEB = __dirname;
const ASSETS = path.join(WEB, 'assets');
const HTML = ['dashboard.html', 'wall.html', 'login.html'];

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}
function eq(got, want, what) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + g + '\n  want ' + w);
}

function walk(dir, out) {
  out = out || [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const jsFiles = walk(ASSETS).filter(f => f.endsWith('.js')).sort();

// ---- comment-stripping + template-literal scanning ----------------------
// Strip // and /* */ comments while leaving strings and template literals
// intact. This is deliberately small: the modules use ordinary JS, and the
// only thing we must not do is count a comment as code.
function stripComments(src) {
  let out = '';
  let i = 0;
  let state = 'code';
  let prev = '';
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') { state = 'line'; i += 2; continue; }
      if (c === '/' && d === '*') { state = 'block'; i += 2; continue; }
      // A regex literal can contain `//` (e.g. /^https?:\/\//). Copy it
      // whole when the previous significant token can start an expression,
      // so those slashes are never mistaken for a line comment.
      if (c === '/' && (prev === '' || /[([{=,:;!&|?+\-*%^~<>]/.test(prev))) {
        out += c; i++;
        let inClass = false;
        while (i < src.length) {
          const ch = src[i];
          out += ch;
          if (ch === '\\') { out += src[i + 1] || ''; i += 2; continue; }
          if (ch === '[') inClass = true;
          else if (ch === ']') inClass = false;
          else if (ch === '/' && !inClass) { i++; break; }
          i++;
        }
        prev = '/';
        continue;
      }
      if (c === "'") { state = 'sq'; out += c; prev = c; i++; continue; }
      if (c === '"') { state = 'dq'; out += c; prev = c; i++; continue; }
      if (c === '`') { state = 'tpl'; out += c; prev = c; i++; continue; }
      out += c;
      if (!/\s/.test(c)) prev = c;
      i++; continue;
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += c; }
      i++; continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') { state = 'code'; i += 2; }
      else i++;
      continue;
    }
    // inside a quoted string or template literal
    out += c;
    if (c === '\\') { out += src[i + 1] || ''; i += 2; continue; }
    if (state === 'sq' && c === "'") state = 'code';
    else if (state === 'dq' && c === '"') state = 'code';
    else if (state === 'tpl' && c === '`') state = 'code';
    i++;
  }
  return out;
}

// Return only the literal text of template literals, with ${...}
// interpolations skipped (nested braces included).
function templateTexts(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] !== '`') continue;
    let j = i + 1, buf = '';
    while (j < src.length) {
      if (src[j] === '\\') { buf += src.slice(j, j + 2); j += 2; continue; }
      if (src[j] === '$' && src[j + 1] === '{') {
        let depth = 1;
        j += 2;
        while (j < src.length && depth) {
          if (src[j] === '{') depth++;
          else if (src[j] === '}') depth--;
          j++;
        }
        continue;
      }
      if (src[j] === '`') break;
      buf += src[j];
      j++;
    }
    out.push(buf);
    i = j;
  }
  return out;
}

// ---- HTML shells --------------------------------------------------------
for (const name of HTML) {
  const file = path.join(WEB, name);
  const html = fs.readFileSync(file, 'utf8');
  const label = name + ': ';

  eq((html.match(/<style\b/gi) || []).length, 0, label + 'zero <style> tags');

  const openScripts = html.match(/<script\b/gi) || [];
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  eq(scripts.length, openScripts.length, label + 'every <script> is closed');
  for (const m of scripts) {
    ok(/\bsrc\s*=\s*["']\/assets\/[^"']+["']/i.test(m[1]),
      label + 'every <script> loads /assets/... via src');
    eq(m[2].trim(), '', label + 'every <script> body is empty');
  }

  eq((html.match(/\bon[a-z]+\s*=/gi) || []).length, 0, label + 'zero inline on*= handlers');
  eq((html.match(/(?:^|[\s"'])style\s*=/gi) || []).length, 0, label + 'zero style= attributes');

  const assets = [...html.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi)]
    .map(m => m[1]).filter(u => u.startsWith('/assets/'));
  for (const u of assets) {
    const rel = u.replace(/^\/assets\//, '').split(/[?#]/)[0];
    const onDisk = path.join(ASSETS, rel);
    ok(fs.existsSync(onDisk) && fs.statSync(onDisk).isFile(),
      label + u + ' exists under web/assets/');
  }
}

// ---- JS modules ---------------------------------------------------------
ok(jsFiles.length > 0, 'found JS modules under web/assets/');

for (const file of jsFiles) {
  const rel = path.relative(WEB, file);
  const src = fs.readFileSync(file, 'utf8');
  const code = stripComments(src);

  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    console.error('FAIL: ' + rel + ' fails node --check\n' + String(e.stderr || e.message));
  }

  const htmlApi = code.match(/\.(?:innerHTML|outerHTML|cssText)\b|\binsertAdjacentHTML\b/g) || [];
  eq(htmlApi, [], rel + ': zero .innerHTML/.outerHTML/insertAdjacentHTML/.cssText');

  const evalApi = code.match(/\beval\s*\(|\bnew\s+Function\s*\(/g) || [];
  eq(evalApi, [], rel + ': zero eval( or new Function(');

  for (const text of templateTexts(code)) {
    const handlers = text.match(/(?:^|[\s"'])on[a-z]+\s*=/gi) || [];
    eq(handlers, [], rel + ': zero inline on*= attributes inside template literals');
  }
}

if (failed) {
  console.error(failed + ' failure(s) across ' + (HTML.length + jsFiles.length) + ' files');
  process.exit(1);
}
console.log('csp_hygiene_test: ok (' + HTML.length + ' shells, ' + jsFiles.length + ' JS modules)');
