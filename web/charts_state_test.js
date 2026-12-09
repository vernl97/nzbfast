// Dashboard-stream state helpers (`node web/charts_state_test.js`).
//
// Pins the pure helpers lifted out of the SSE client in charts.js:
//   - sseFrames: which completed frames carry a `data:` payload, what is
//     left for the next chunk, and that non-data frames are consumed;
//   - liveEligible: every gate liveStart used to read inline;
//   - liveStopDelay: the one-minute hold-off after a silent buffering proxy;
//   - pollCursor: a revision is sent only for the window it was fetched for;
//   - liveFresh: the stream still matches the wanted window and is recent.
//
// The helpers are lifted the same way sse_perf_test.js does it, because the
// dashboard modules import each other and touch the DOM at load.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const chartsSrc = fs.readFileSync(
  path.join(__dirname, 'assets/dashboard/charts.js'), 'utf8');

function lift(name) {
  const at = chartsSrc.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in charts.js');
  const i = chartsSrc.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < chartsSrc.length; j++) {
    if (chartsSrc[j] === '{') depth++;
    else if (chartsSrc[j] === '}' && --depth === 0) return chartsSrc.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

const sseAppend = new Function(lift('sseAppend') + '\nreturn sseAppend;')();
const sseFrames = new Function(lift('sseFrames') + '\nreturn sseFrames;')();
const liveEligible = new Function(lift('liveEligible') + '\nreturn liveEligible;')();
const liveStopDelay = new Function(lift('liveStopDelay') + '\nreturn liveStopDelay;')();
const pollCursor = new Function(lift('pollCursor') + '\nreturn pollCursor;')();

// ---- sseFrames: payloads, remainder, and non-data frames ----------------
{
  assert.deepStrictEqual(sseFrames('data: {"a":1}\n\n'),
    { frames: ['{"a":1}'], rest: '' },
    'sseFrames: one complete data frame');

  assert.deepStrictEqual(sseFrames('data: 1\n\ndata: 2\n\n'),
    { frames: ['1', '2'], rest: '' },
    'sseFrames: every complete data frame, in order');

  assert.deepStrictEqual(sseFrames(': keepalive\n\nevent: tick\n\ndata: 3\n\n'),
    { frames: ['3'], rest: '' },
    'sseFrames: comment/event frames are consumed, not returned');

  assert.deepStrictEqual(sseFrames('event: tick\ndata: 3\n\n'),
    { frames: [], rest: '' },
    'sseFrames: a frame whose first line is not data: yields no payload');

  assert.deepStrictEqual(sseFrames('data: {"a":1}\n\ndata: {"b":'),
    { frames: ['{"a":1}'], rest: 'data: {"b":' },
    'sseFrames: the unfinished frame stays in the remainder');

  assert.deepStrictEqual(sseFrames('data:{"a":1}\n\n'),
    { frames: [], rest: '' },
    'sseFrames: the daemon\'s "data: " prefix is what makes a payload');

  assert.deepStrictEqual(sseFrames(''),
    { frames: [], rest: '' },
    'sseFrames: an empty buffer has no frames');
}

// ---- sseFrames: a frame split across decoded chunks ---------------------
{
  let buf = '';
  buf = sseAppend(buf, 'data: {"a":');
  assert.deepStrictEqual(sseFrames(buf), { frames: [], rest: 'data: {"a":' },
    'sseFrames: no frame until the blank-line terminator arrives');

  buf = sseAppend(buf, '1}\n\n');
  assert.deepStrictEqual(sseFrames(buf), { frames: ['{"a":1}'], rest: '' },
    'sseFrames: the joined chunk yields one complete payload');
}

// ---- liveEligible: every start gate ------------------------------------
{
  const open = {
    live: null, liveOk: true, hidden: false, keyPrompt: null,
    keyHandoff: null, now: 1000, retryAt: 1000, hasAbort: true,
  };
  assert.strictEqual(liveEligible(open), true, 'liveEligible: all gates open');

  for (const [field, value, why] of [
    ['live', {}, 'a stream is already running'],
    ['liveOk', false, 'the last poll failed'],
    ['hidden', true, 'the tab is hidden'],
    ['keyPrompt', 'prompt', 'key entry is being asked'],
    ['keyHandoff', 'handoff', 'the key is being handed off'],
    ['hasAbort', false, 'AbortController is unavailable'],
  ]) {
    assert.strictEqual(liveEligible({ ...open, [field]: value }), false,
      'liveEligible: false when ' + why);
  }

  assert.strictEqual(liveEligible({ ...open, now: 999 }),
    false, 'liveEligible: still inside the retry delay');
  assert.strictEqual(liveEligible({ ...open, now: 1001 }),
    true, 'liveEligible: the delay expiring opens the gate');
}

// ---- liveStopDelay: a silent stream waits, a live one does not ----------
{
  assert.strictEqual(liveStopDelay(null, 10000), 0,
    'liveStopDelay: no stream has no delay');
  assert.strictEqual(liveStopDelay({ got: 0, opened: 1000 }, 4000), 0,
    'liveStopDelay: exactly 3 s of silence is not yet a proxy hold-off');
  assert.strictEqual(liveStopDelay({ got: 0, opened: 999 }, 4000), 60000,
    'liveStopDelay: past 3 s with no frame waits a minute');
  assert.strictEqual(liveStopDelay({ got: 1, opened: 0 }, 90000), 0,
    'liveStopDelay: a stream that heard a frame reconnects immediately');
}

// ---- pollCursor: revisions belong to the window they came from ----------
{
  const matched = pollCursor({
    qwin: 'q1', win: 'h1', qAppliedWin: 'q1', histAppliedWin: 'h1',
    dashQRev: 7, dashHRev: 9,
  });
  assert.deepStrictEqual(matched, { qrev: 7, hrev: 9 },
    'pollCursor: matching windows send their saved revisions');

  assert.deepStrictEqual(pollCursor({
    qwin: 'q2', win: 'h1', qAppliedWin: 'q1', histAppliedWin: 'h1',
    dashQRev: 7, dashHRev: 9,
  }), { qrev: 0, hrev: 9 },
  'pollCursor: a moved queue window resets only the queue revision');

  assert.deepStrictEqual(pollCursor({
    qwin: 'q1', win: 'h2', qAppliedWin: 'q1', histAppliedWin: 'h1',
    dashQRev: 7, dashHRev: 9,
  }), { qrev: 7, hrev: 0 },
  'pollCursor: a moved history window resets only the history revision');

  assert.deepStrictEqual(pollCursor({
    qwin: 'q1', win: 'h1', qAppliedWin: null, histAppliedWin: null,
    dashQRev: 7, dashHRev: 9,
  }), { qrev: 0, hrev: 0 },
  'pollCursor: a window never fetched has no revision to trust');

  assert.deepStrictEqual(pollCursor({
    qwin: 'q1', win: 'h1', qAppliedWin: 'q1', histAppliedWin: 'h1',
    dashQRev: 0, dashHRev: 0,
  }), { qrev: 0, hrev: 0 },
  'pollCursor: a live zero revision is sent as zero');
}

// ---- liveFresh: right window, recent frame -----------------------------
function buildLiveFresh(stream, wanted, now) {
  return new Function(
    'live', 'liveWindow', 'Date',
    lift('liveFresh') + '\nreturn liveFresh;'
  )(stream, () => wanted, { now: () => now });
}

{
  assert.strictEqual(buildLiveFresh(null, 'w', 1000)(), false,
    'liveFresh: no stream is never fresh');
  assert.strictEqual(buildLiveFresh({ win: 'w', seen: 0 }, 'w', 2999)(), true,
    'liveFresh: matching window and a frame under 3 s old');
  assert.strictEqual(buildLiveFresh({ win: 'w', seen: 0 }, 'w', 3000)(), false,
    'liveFresh: 3 s without a frame is stale');
  assert.strictEqual(buildLiveFresh({ win: 'w', seen: 0 }, 'other', 1000)(), false,
    'liveFresh: a changed window invalidates the stream');
}

console.log('charts_state_test: ok');
