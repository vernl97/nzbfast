#!/usr/bin/env node
// Assemble web/dashboard.html from its parts - the Node twin of
// crates/nzbfast-api/src/dashinclude.rs, which documents the format and
// the three rules. Held byte-for-byte to the Rust one by
// `assembled_page_is_identical_in_every_language` (assets.rs).
//
//   const { assemble } = require('./dashboard/assemble.js');
//   const page = assemble();            // web/ beside this file
//
//   node web/dashboard/assemble.js > page.html   # for external tools
'use strict';
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..');
const OPEN = '<!--#include ';
const CLOSE = '-->';
const PART = /^dashboard(\/[a-z0-9_-]+)+\.(css|js)$/;

function target(line) {
  if (!line.startsWith(OPEN)) return null;
  if (!line.endsWith(CLOSE)) throw new Error('malformed include marker: ' + JSON.stringify(line));
  const rel = line.slice(OPEN.length, -CLOSE.length);
  if (!PART.test(rel)) throw new Error('include path not allowed: ' + JSON.stringify(rel));
  return rel;
}

function assemble(web = WEB) {
  const shell = fs.readFileSync(path.join(web, 'dashboard.html'), 'utf8');
  let out = '';
  for (const line of shell.split(/(?<=\n)/)) {
    const rel = target(line.replace(/\r?\n$/, ''));
    if (rel === null) { out += line; continue; }
    const part = fs.readFileSync(path.join(web, rel), 'utf8');
    if (!part.endsWith('\n')) throw new Error(rel + ': a part must be non-empty and end in a newline');
    if (part.split('\n').some(l => l.startsWith(OPEN))) throw new Error(rel + ': a part may not include another part');
    out += part;
  }
  return out;
}

module.exports = { assemble };

if (require.main === module) process.stdout.write(assemble(process.argv[2] || WEB));
