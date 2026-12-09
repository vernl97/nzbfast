// Unit tests for queue-actions.js pure logic (`node web/queue_actions_test.js`).
//
// Same approach as web/fmt_test.js and web/capchip_test.js: the dashboard
// ships without a build step or a test runner, so lift the real function
// bodies out of the module and inject the handful of page globals they use.
// A copy here could drift from what ships; these tests exercise the source.
//
// What they pin: the pause-cost ranking that decides which row's warning
// the header shows, and the two "files were kept" notices whose whole job
// is to say where the user's files might be and to escape the release name
// and path they came from.
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/queue-actions.js', 'utf8');

function lift(name) {
  // Function bodies are brace-balanced; scan from the declaration.
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in queue-actions.js');
  let i = page.indexOf('{', at), depth = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) { end = j + 1; break; }
  }
  if (end < 0) throw new Error('unbalanced body for ' + name);
  return page.slice(at, end);
}

// The page globals these functions call. t() renders the English default
// with its placeholders filled, which is what a browser with no catalogue
// does too; tn() makes the same one/many choice English does.
const t = (k, d, v) => String(d).replace(/\{(\w+)\}/g, (m, n) => (v && n in v) ? String(v[n]) : m);
const tn = (base, n, one, many) => String(n === 1 ? one : many).replace('{n}', String(n));
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const escA = s => esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const svgIc = name => '<svg data-i="' + name + '"></svg>';

const pauseCostWorse = new Function('return (' + lift('pauseCostWorse') + ')')();
const pauseCostGB = new Function('return (' + lift('pauseCostGB') + ')')();
const pauseCostOf = slots => new Function('lastQ', 'pauseCostWorse',
  'return (' + lift('pauseCostOf') + ')')({ slots }, pauseCostWorse);
const deleteKeptRow = new Function('t', 'esc', 'escA', 'svgIc',
  'return (' + lift('deleteKeptRow') + ')')(t, esc, escA, svgIc);
const histUpgradedRow = new Function('t', 'tn', 'esc', 'escA',
  'return (' + lift('histUpgradedRow') + ')')(t, tn, esc, escA);

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}
function is(got, want, what) {
  if (got === want) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
}

// --- pause cost ranking ------------------------------------------------
// A refetch row always outranks a disk row: the refetch row loses bytes
// that cannot be resumed, whatever its size. Only within one kind does
// the byte count decide.
is(pauseCostWorse({ kind: 'refetch', bytes: 0 }, { kind: 'disk', bytes: 1e12 }), true,
  'a refetch row is worse than a disk row even at zero bytes');
is(pauseCostWorse({ kind: 'disk', bytes: 1e12 }, { kind: 'refetch', bytes: 1 }), false,
  'a huge disk row is still not worse than a refetch row');
is(pauseCostWorse({ kind: 'disk', bytes: 10 }, { kind: 'disk', bytes: 5 }), true,
  'within disk, the larger byte count wins');
is(pauseCostWorse({ kind: 'disk', bytes: 5 }, { kind: 'disk', bytes: 5 }), false,
  'equal disk rows keep the current worst');
is(pauseCostWorse({ kind: 'refetch' }, { kind: 'disk', bytes: 9e9 }), true,
  'a missing bytes field counts as zero, not as a crash');

is(pauseCostGB({ bytes: 1500000000 }), '1.5', 'pauseCostGB renders decimal GB');
is(pauseCostGB({ bytes: 0 }), '0.0', 'zero bytes still renders a figure');
is(pauseCostGB({ kind: 'refetch' }), '0.0', 'a row without bytes renders zero');
is(pauseCostGB(null), '0.0', 'no pause cost renders zero, never NaN');

// --- pauseCostOf -------------------------------------------------------
is(pauseCostOf([])(null), null, 'an empty queue has no cost');
is(pauseCostOf(undefined)([]), null, 'a missing queue has no cost');

const slots = [
  { nzo_id: 'a', pause_cost: { kind: 'disk', bytes: 10 } },
  { nzo_id: 'b', pause_cost: { kind: 'refetch', bytes: 1 } },
  { nzo_id: 'c', pause_cost: { kind: 'disk', bytes: 99 } },
  { nzo_id: 'd' },
  { nzo_id: 'e', pause_cost: null },
];
is(pauseCostOf(slots)(null), slots[1].pause_cost,
  'a whole-queue pause reports the worst row');
is(pauseCostOf(slots)([]), slots[1].pause_cost,
  'an empty id list means the whole queue');
is(pauseCostOf(slots)(['a', 'c']), slots[2].pause_cost,
  'a selected set reports the worst row in that set');
is(pauseCostOf(slots)(['a', 'd']), slots[0].pause_cost,
  'rows without a pause cost are skipped');
is(pauseCostOf(slots)(['nope']), null,
  'a set that matches no row has no cost');
is(pauseCostOf([{ nzo_id: 'x' }])(null), null,
  'a queue with no pause costs has no cost');

// --- deleteKeptRow -----------------------------------------------------
// The ordinary "files could not be removed" note: name and path escaped,
// a dismiss control, and no retry button unless the daemon kept the NZB.
{
  const out = deleteKeptRow({ name: 'Release <x>', path: '/dl/a&b' });
  ok(out.includes('was deleted from the list, but its files could not be removed'),
    'the normal note says the files could not be removed: ' + out);
  ok(out.includes('Release &lt;x&gt;'), 'the release name is HTML-escaped: ' + out);
  ok(out.includes('/dl/a&amp;b'), 'the path is HTML-escaped: ' + out);
  ok(!out.includes('did not answer in time'), 'a completed refusal does not claim a timeout');
  ok(!out.includes('class="dim"'), 'no daemon reason, no reason span');
  ok(out.includes('data-act="dismiss-delete-kept"'), 'the note carries its dismiss control');
  ok(!out.includes('data-act="retry-delete-kept"'), 'no kept NZB means no re-add button');
}

// A timed-out Trash call says where the files may be as well as where
// they were, because the move it started can still finish.
{
  const out = deleteKeptRow({ name: 'n', path: '/p', pending: true });
  ok(out.includes('Trash did not answer in time'), 'pending says the Trash timed out: ' + out);
  ok(!out.includes('files could not be removed'), 'pending does not claim the files stayed put');
  ok(out.includes('<bdi>/p</bdi>'), 'pending still names the folder');
}

// The daemon's own sentence is quoted in full and escaped, not sliced.
{
  const out = deleteKeptRow({ name: 'n', path: '/p', why: '<reason>' });
  ok(out.includes('<span class="dim">&lt;reason&gt;</span>'),
    'the daemon reason is shown escaped: ' + out);
}

// A kept NZB adds the way back, and the path in its data attribute is
// attribute-escaped too.
{
  const out = deleteKeptRow({ name: 'n', path: '/a"b', retry: true });
  ok(out.includes('data-act="retry-delete-kept"'), 'a kept NZB gets a re-add button: ' + out);
  ok(out.includes('<svg data-i="dl"></svg>'), 'the re-add button carries the download icon: ' + out);
  ok(out.includes('data-p="/a&quot;b"'), 'the path in data-p is attribute-escaped: ' + out);
}

// --- histUpgradedRow ---------------------------------------------------
// The count picks the English one/many form, and the "kept" clause only
// appears when at least one row could not be re-checked.
{
  const out = histUpgradedRow({ corrected: 1, kept: 0 });
  ok(out.includes('1 download now shows the quality read from the file itself.'),
    'one corrected row is singular: ' + out);
  ok(!out.includes('keeps the label'), 'no kept rows, no kept clause');
  ok(out.includes('data-act="dismiss-history-upgraded"'), 'the note carries its dismiss control');
}
{
  const out = histUpgradedRow({ corrected: 3, kept: 2 });
  ok(out.includes('3 downloads now show the quality read from the file itself.'),
    'several corrected rows are plural: ' + out);
  ok(out.includes('2 downloads whose files are no longer on disk keep the labels they were saved with.'),
    'several kept rows are plural: ' + out);
}
{
  const out = histUpgradedRow({ corrected: 0, kept: 1 });
  ok(out.includes('0 downloads now show the quality read from the file itself.'),
    'zero corrected rows still state the count: ' + out);
  ok(out.includes('1 download whose files are no longer on disk keeps the label it was saved with.'),
    'one kept row is singular: ' + out);
}

if (failed) { console.error(failed + ' queue-actions assertion(s) failed'); process.exit(1); }
console.log('queue-actions: all assertions passed');
