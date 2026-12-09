// Static dashboard module-graph gate (`node web/module_graph_test.js`).
//
// The dashboard has no bundler, so its import graph is the runtime graph. A
// mutual import pair is not cosmetic: it puts module-evaluation order in
// charge of correctness (the TDZ bootstrap this refactor removed), and it
// makes a leaf module silently depend on the page's largest modules.
//
// This test is intentionally dependency-free and static: it reads the shipped
// sources, builds the dashboard→dashboard graph, and fails on any cycle or
// mutual pair. It also pins the service-registry invariant that replaced the
// deleted cycles: every services.js forwarder must have exactly one
// synchronous runtime registration.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'assets', 'dashboard');
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.js')).sort();
const fileSet = new Set(files);

let failed = 0;
function fail(msg) {
  failed++;
  console.error('FAIL: ' + msg);
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function staticTargets(src) {
  const out = new Set();
  const re = /(?:^|\n)\s*(?:import|export)\s+[^;]*?\bfrom\s*['"](\.\/[^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const target = path.basename(m[1]);
    if (fileSet.has(target)) out.add(target);
  }
  const side = /(?:^|\n)\s*import\s*['"](\.\/[^'"]+)['"]/g;
  while ((m = side.exec(src))) {
    const target = path.basename(m[1]);
    if (fileSet.has(target)) out.add(target);
  }
  return out;
}

const graph = new Map();
for (const f of files) {
  const src = fs.readFileSync(path.join(DIR, f), 'utf8');
  const code = stripComments(src);
  if (/^\s*import\s*\(/m.test(code)) fail(f + ' uses a dynamic import()');
  if (/\bqueueMicrotask\s*\(/.test(code)) fail(f + ' uses queueMicrotask (deferred bootstrap)');
  graph.set(f, staticTargets(code));
}

// Mutual pairs first: the message is clearer than a raw SCC.
const seen = new Set();
for (const [a, out] of graph) {
  for (const b of out) {
    const key = [a, b].sort().join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    if (graph.get(b).has(a)) fail('mutual import pair: ' + a + ' <-> ' + b);
  }
}

// Full cycle detection (a 3+ module cycle is not a mutual pair).
let index = 0;
const stack = [];
const onStack = new Set();
const num = new Map();
const low = new Map();
function walk(v) {
  num.set(v, ++index);
  low.set(v, index);
  stack.push(v);
  onStack.add(v);
  for (const w of graph.get(v) || []) {
    if (!num.has(w)) { walk(w); low.set(v, Math.min(low.get(v), low.get(w))); }
    else if (onStack.has(w)) low.set(v, Math.min(low.get(v), num.get(w)));
  }
  if (low.get(v) === num.get(v)) {
    const scc = [];
    let w;
    do { w = stack.pop(); onStack.delete(w); scc.push(w); } while (w !== v);
    if (scc.length > 1) fail('import cycle: ' + scc.sort().join(' -> '));
  }
}
for (const f of files) if (!num.has(f)) walk(f);

// core.js compatibility: every symbol that moved to a leaf must remain
// re-exported from core, because baseline call sites and source tests import
// them there. The multi-declarator parser below also catches `export let a, b`
// omissions that a per-line grep would miss.
function coreExports(src) {
  const out = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([\s\S]*?);/gm)) {
    const text = m[1];
    let depth = 0, start = 0, quote = '';
    const add = part => {
      const name = part.split('=')[0].trim().replace(/[,\s]+$/, '');
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.add(name);
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) { if (c === quote && text[i - 1] !== '\\') quote = ''; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (c === ',' && depth === 0) { add(text.slice(start, i)); start = i + 1; }
    }
    add(text.slice(start));
  }
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) out.add(name);
    }
  }
  return out;
}

const CORE_COMPAT = [
  // moved to api.js
  'ERR_UNREACHABLE', 'key', 'keyEpoch', 'adoptKey', 'keyRotating', 'keyRotateDone',
  'keyRotateStart', 'keyRotateEnd', 'urlKey', '_set_urlKey', 'keyHandoff',
  'nzbkeyMem', '_set_nzbkeyMem', 'keyPrompt', 'keyResolve', 'keyDeclined',
  '_set_keyDeclined', 'keyNotice', 'reenterKey', 'ensureKey', 'keyFinish',
  'keyCancel', 'keyToggleShow', 'keySubmit', 'api', 'readJson', 'httpFail',
  'fetchFail',
  // moved to i18n.js / state.js
  'I18N', '_set_I18N', 't', 'tn', 'tErr', 'tStatus', '_pr', '_nf', 'num',
  'UNIT_EN', 'unit', 'rateParts', 'fmtRate', 'UNIT_BITS', '_set_UNIT_BITS',
  // shared auth predicates
  'authFail', 'signInIfAsked',
];
{
  const coreSrc = stripComments(fs.readFileSync(path.join(DIR, 'core.js'), 'utf8'));
  const exported = coreExports(coreSrc);
  for (const name of CORE_COMPAT) {
    if (!exported.has(name)) fail(`core.js no longer re-exports ${name}`);
  }
}

// services.js forwarders ↔ runtime registrations.
const svcSrc = fs.readFileSync(path.join(DIR, 'services.js'), 'utf8');
const forwarders = new Set();
for (const m of svcSrc.matchAll(
  /^export const ([A-Za-z0-9_$]+)\s*=\s*\(\.\.\.a\)\s*=>\s*runtime\.\1\(\.\.\.a\);$/gm)) {
  forwarders.add(m[1]);
}
const registrations = new Map();
for (const f of files) {
  const src = fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const m of src.matchAll(/Object\.assign\(runtime,\s*\{([^}]*)\}\)/g)) {
    for (const name of m[1].split(',').map(s => s.trim()).filter(Boolean)) {
      registrations.set(name, (registrations.get(name) || 0) + 1);
    }
  }
}
for (const name of forwarders) {
  const n = registrations.get(name) || 0;
  if (n !== 1) fail(`services forwarder ${name} has ${n} runtime registrations (want exactly 1)`);
}
for (const [name] of registrations) {
  if (!forwarders.has(name)) fail(`runtime registration ${name} has no services forwarder`);
}

if (!failed) {
  console.log(`module_graph_test: ok (${files.length} modules, ${forwarders.size} forwarders, 0 cycles)`);
}
process.exit(failed ? 1 : 0);
