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
const cssFiles = walk(ASSETS).filter(f => f.endsWith('.css')).sort();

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

// ---- module graph -------------------------------------------------------
// Static import/export-from specifiers in a module, comments stripped so a
// commented-out import never drags a file into the graph.
function staticSpecifiers(src) {
  const code = stripComments(src);
  const out = [];
  let m;
  const imports = /(?:^|[\s;])import\s+(?:[\s\S]*?\sfrom\s+)?["']([^"']+)["']/g;
  while ((m = imports.exec(code))) out.push(m[1]);
  const reexports = /(?:^|[\s;])export\s+[\s\S]*?\sfrom\s+["']([^"']+)["']/g;
  while ((m = reexports.exec(code))) out.push(m[1]);
  return out;
}

// Resolve a specifier relative to its importing module to an absolute path
// under web/assets/, or null for a bare/remote specifier. Only our own
// zero-build modules are in play here, so every real specifier is relative.
function resolveSpec(fromFile, spec) {
  if (spec.startsWith('/assets/')) {
    return path.join(ASSETS, spec.replace(/^\/assets\//, '').split(/[?#]/)[0]);
  }
  if (!spec.startsWith('.')) return null;
  return path.resolve(path.dirname(fromFile), spec.split(/[?#]/)[0]);
}

// The transitive static module graph reachable from one entry module.
function moduleGraph(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of staticSpecifiers(fs.readFileSync(file, 'utf8'))) {
      const resolved = resolveSpec(file, spec);
      if (resolved && resolved.endsWith('.js') && fs.existsSync(resolved)) {
        queue.push(resolved);
      }
    }
  }
  return seen;
}

function assetUrl(abs) {
  return '/assets/' + path.relative(ASSETS, abs).split(path.sep).join('/');
}

const PRELOAD_RE = /<link\b[^>]*\brel\s*=\s*["']modulepreload["'][^>]*>/gi;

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

  // Every <link rel="modulepreload"> must point at a real .js module under
  // web/assets/. The generic loop above already proves it exists; this adds
  // the shape contract and names the preload in the failure.
  for (const tag of html.match(PRELOAD_RE) || []) {
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
    ok(Boolean(href), label + 'every modulepreload has an href');
    if (!href) continue;
    ok(href.startsWith('/assets/'), label + href + ' is under /assets/');
    ok(href.split(/[?#]/)[0].endsWith('.js'), label + href + ' is a .js module');
    const onDisk = path.join(ASSETS, href.replace(/^\/assets\//, '').split(/[?#]/)[0]);
    ok(fs.existsSync(onDisk) && fs.statSync(onDisk).isFile(),
      label + 'modulepreload ' + href + ' exists under web/assets/');
  }
}

// ---- manual iframe sandbox ----------------------------------------------
// The dashboard embeds /manual in #hdFrame. It must run the manual's scripts
// and let a user-activated link leave the frame, but nothing else: adding
// allow-same-origin would hand the dashboard's origin back to framed content,
// and forms/popups/modals/downloads are not needed to read the manual.
{
  const html = fs.readFileSync(path.join(WEB, 'dashboard.html'), 'utf8');
  const frame = (html.match(/<iframe\b[^>]*\bid\s*=\s*["']hdFrame["'][^>]*>/i) || [])[0];
  ok(Boolean(frame), 'dashboard.html: #hdFrame iframe exists');
  const sandbox = frame && (frame.match(/\bsandbox\s*=\s*["']([^"']*)["']/i) || [])[1];
  eq(
    (sandbox || '').trim().split(/\s+/).filter(Boolean).sort(),
    ['allow-scripts', 'allow-top-navigation-by-user-activation'],
    '#hdFrame sandbox is exactly allow-scripts + user-activated top navigation'
  );
  ok(!/allow-same-origin/i.test(sandbox || ''),
    '#hdFrame never grants allow-same-origin');
}

// ---- modulepreload completeness -----------------------------------------
// Each shell must preload exactly the modules its entry transitively imports:
// nothing missing (a late-discovery waterfall) and nothing stale (a rename
// left behind), and no classic <script> such as theme-boot.js.
for (const [shell, entry] of [
  ['dashboard.html', path.join(ASSETS, 'dashboard', 'main.js')],
  ['wall.html', path.join(ASSETS, 'wall', 'main.js')],
]) {
  const html = fs.readFileSync(path.join(WEB, shell), 'utf8');
  const preloads = (html.match(PRELOAD_RE) || [])
    .map(tag => (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1])
    .filter(Boolean).sort();
  const graph = [...moduleGraph(entry)].map(assetUrl).sort();
  eq(preloads, graph, shell + ' modulepreloads match its module graph exactly');
}

// ---- dashboard handler wiring -------------------------------------------
// The dashboard dispatches through two registries: static controls name a
// `data-sh-<event>` id that must exist in `STATIC_HANDLERS`, and dynamic
// markup names a `data-act*` id that must exist in `DYN_ACTIONS`. Opaque
// auto-generated names (`sh0`, `d_fn_12`) are banned: the page is read by
// people, and a missing/renamed wiring must fail here rather than silently
// doing nothing in the browser.
{
  const dashHtml = fs.readFileSync(path.join(WEB, 'dashboard.html'), 'utf8');
  const eventsSrc = fs.readFileSync(path.join(ASSETS, 'dashboard', 'events.js'), 'utf8');
  const dashModules = fs.readdirSync(path.join(ASSETS, 'dashboard'))
    .filter(f => f.endsWith('.js'))
    .map(f => ({
      name: 'web/assets/dashboard/' + f,
      src: fs.readFileSync(path.join(ASSETS, 'dashboard', f), 'utf8'),
    }));

  const regs = [...eventsSrc.matchAll(
    /regStatic\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g)]
    .map(m => ({ ev: m[1], id: m[2] }));
  const regSet = new Set(regs.map(r => r.ev + '|' + r.id));
  const usedStatics = [...dashHtml.matchAll(
    /data-sh-([a-z]+)\s*=\s*["']([^"']+)["']/g)]
    .map(m => ({ ev: m[1], id: m[2] }));
  const usedSet = new Set(usedStatics.map(r => r.ev + '|' + r.id));

  eq([...usedSet].filter(k => !regSet.has(k)), [],
    'dashboard.html: every data-sh-* id has a regStatic handler');
  eq([...regSet].filter(k => !usedSet.has(k)), [],
    'events.js: every regStatic handler is used by dashboard.html');

  for (const { id } of usedStatics) {
    ok(!/^sh\d+$/.test(id), 'dashboard.html: data-sh-* ids must be semantic, not ' + id);
  }
  for (const { id } of regs) {
    ok(!/^sh\d+$/.test(id), 'events.js: regStatic ids must be semantic, not ' + id);
  }

  // Literal dynamic action ids in markup/templates. Values such as
  // `data-act="${act}"` are computed and skipped.
  const ACT_ATTR = /data-(?:act|ctx|ev-[a-z]+|act-[a-z]+)\s*=\s*["']([^"']*)["']/g;
  const actRefs = [];
  for (const mod of dashModules) {
    for (const m of mod.src.matchAll(ACT_ATTR)) {
      if (!m[1] || m[1].includes('${')) continue;
      actRefs.push({ file: mod.name, id: m[1] });
    }
  }

  const dynKeys = [...eventsSrc.matchAll(
    /DYN_ACTIONS\s*\[\s*["']([^"']+)["']\s*\]\s*=|DYN_ACTIONS\.([A-Za-z0-9_]+)\s*=/g)]
    .map(m => m[1] || m[2]);
  const dynSet = new Set(dynKeys);

  eq([...new Set(actRefs.map(r => r.id))].filter(id => !dynSet.has(id)), [],
    'dashboard modules: every data-act*/data-ctx/data-ev-* id exists in DYN_ACTIONS');
  for (const { file, id } of actRefs) {
    ok(!/^d_[A-Za-z0-9_]+_\d+$/.test(id),
      file + ': data-act* ids must be semantic, not ' + id);
  }
  for (const key of dynKeys) {
    ok(!/^d_[A-Za-z0-9_]+_\d+$/.test(key),
      'events.js: DYN_ACTIONS keys must be semantic, not ' + key);
    const used = dashModules.some(mod =>
      mod.src.includes("'" + key + "'") || mod.src.includes('"' + key + '"'));
    ok(used, 'events.js: DYN_ACTIONS["' + key + '"] is never referenced by dashboard markup');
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

// ---- CSS stylesheets ----------------------------------------------------
ok(cssFiles.length > 0, 'found CSS stylesheets under web/assets/');

for (const file of cssFiles) {
  const rel = path.relative(WEB, file);
  const src = fs.readFileSync(file, 'utf8');
  const stray = src.match(/<\/?(?:style|script)\b|<!--|-->|__NZBFAST_[A-Z0-9_]+__/gi) || [];
  eq(stray, [], rel + ': zero stray HTML/script/style tags or build markers in CSS');

  // Verify balanced braces after stripping CSS comments and strings so a
  // broken splitter fragment can never silently swallow `:root` tokens.
  const stripped = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  let depth = 0;
  let minDepth = 0;
  for (const ch of stripped) {
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth < minDepth) minDepth = depth; }
  }
  ok(depth === 0 && minDepth === 0, rel + ': balanced CSS braces (depth=' + depth + ', min=' + minDepth + ')');
}

if (failed) {
  console.error(failed + ' failure(s) across ' + (HTML.length + jsFiles.length + cssFiles.length) + ' files');
  process.exit(1);
}
console.log('csp_hygiene_test: ok (' + HTML.length + ' shells, ' + jsFiles.length + ' JS modules, ' + cssFiles.length + ' CSS files)');
