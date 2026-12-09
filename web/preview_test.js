// Unit tests for the preview panel's codec and verdict helpers
// (`node web/preview_test.js`).
//
// Same approach as web/fmt_test.js and web/capchip_test.js: no build step
// and no test runner, so this lifts the shipped definitions out of
// web/assets/dashboard/preview.js rather than keeping a copy that could
// drift from the ones that ship.
//
// What it pins: the two answers the panel must never blur - "this browser
// cannot decode the codec" (a dead end) and "this container is unproven"
// (worth trying) - plus the remux rescue, the enabled/default track
// selection the remuxer's `a=` index depends on, and the per-browser
// refusal memory. A verdict that guesses here shows the user a black
// rectangle with no reason.
const fs = require('fs');

const src = fs.readFileSync(__dirname + '/assets/dashboard/preview.js', 'utf8');
const body = src
  .replace(/^import\b[^\n]*\n/gm, '')
  .replace(/^export\s+/gm, '');

// Every canPlayType answer comes from this table, so each test states the
// browser it is pretending to be. `_pvAsk` caches per MIME string, and the
// cache is cleared between tests that change the table.
const canPlay = Object.create(null);
const document = {
  createElement: () => ({ canPlayType: m => canPlay[m] || '' }),
};
const localStorage = {};

const preview = new Function(
  'document', 'localStorage', 'MediaSource', 'setTimeout', 'performance', 'fetch', 't',
  body + '\nreturn {pvVideoCodec,pvAudioCodec,pvName,pvDecodes,pvRemuxable,' +
  'pvRefused,pvVerdict,pvAsk,PV_MIME,PV_VFALL,PV_AFALL,PV_NAME,PV_RX_IN,PV_RX_V,_pvAsk};'
)(document, localStorage, undefined, () => 0, { now: () => 0 }, () => {}, (k, d) => d);

const {
  pvVideoCodec, pvAudioCodec, pvName, pvDecodes, pvRemuxable,
  pvRefused, pvVerdict, _pvAsk,
} = preview;

let failed = 0;
function is(got, want, what) {
  if (got === want) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
}
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}

function reset() {
  delete localStorage.nzbfastPvNo;
  for (const k of Object.keys(canPlay)) delete canPlay[k];
  for (const k of Object.keys(_pvAsk)) delete _pvAsk[k];
}
function allow(mime) { canPlay[mime] = 'probably'; }

// --- pvVideoCodec -----------------------------------------------------
is(pvVideoCodec(null), '', 'no video track has no codec string');
is(pvVideoCodec({ codec: 'h264', codec_rfc6381: 'avc1.640028' }),
  'avc1.640028', 'an exact RFC 6381 string is used verbatim');
is(pvVideoCodec({ codec: 'h264' }), 'avc1.42E01E', '8-bit H.264 falls back to the baseline string');
is(pvVideoCodec({ codec: 'hevc' }), 'hvc1.1.6.L93.B0', 'HEVC falls back to the Main profile string');
is(pvVideoCodec({ codec: 'h264', bit_depth: 10 }), '',
  'a deep track without a configuration record answers unknown, not fine');
is(pvVideoCodec({ codec: 'h264', bit_depth: 8 }), 'avc1.42E01E',
  'an explicitly 8-bit track still gets the fallback');
is(pvVideoCodec({ codec: 'mpeg2' }), '', 'a codec with no fallback answers empty');

// --- pvAudioCodec -----------------------------------------------------
is(pvAudioCodec(null), '', 'no audio track has no codec string');
is(pvAudioCodec({ codec: 'ac3' }), 'ac-3', 'AC-3 keeps its RFC 6381 spelling');
is(pvAudioCodec({ codec: 'eac3' }), 'ec-3', 'E-AC-3 keeps its RFC 6381 spelling');
is(pvAudioCodec({ codec: 'aac', codec_rfc6381: 'mp4a.40.5' }),
  'mp4a.40.5', 'an exact audio string is used verbatim');
is(pvAudioCodec({ codec: 'madeup' }), '', 'an unknown audio codec answers empty');

// --- pvName -----------------------------------------------------------
is(pvName('h264'), 'H.264', 'a known video codec is spelt as a format name');
is(pvName('eac3'), 'E-AC-3', 'a known audio codec is spelt as a format name');
is(pvName('mystery'), 'MYSTERY', 'an unknown codec is upper-cased, never dropped');
is(pvName(''), '', 'an empty codec renders empty');
is(pvName(null), '', 'a missing codec renders empty');

// --- pvDecodes --------------------------------------------------------
reset();
allow('video/mp4; codecs="avc1.42E01E"');
is(pvDecodes('avc1.42E01E', false), true,
  'a video codec the MP4 container accepts decodes');
is(pvDecodes('avc1.42E01E', true), false,
  'asking the audio containers about a video codec does not borrow a yes');
is(pvDecodes('', false), false, 'no codec string cannot decode');
is(pvDecodes('nope', false), false, 'a codec no container accepts does not decode');
reset();
allow('audio/mp4; codecs="mp4a.40.2"');
is(pvDecodes('mp4a.40.2', true), true, 'an audio codec is asked in the audio containers');
is(pvDecodes('mp4a.40.2', false), false,
  'asking the video containers about an audio codec does not borrow a yes');

// --- pvRemuxable ------------------------------------------------------
is(pvRemuxable({ container: 'mkv' }, { codec: 'h264' }), true,
  'Matroska H.264 can be rewrapped');
is(pvRemuxable({ container: 'webm' }, { codec: 'vp9' }), true,
  'WebM VP9 can be rewrapped');
is(pvRemuxable({ container: 'avi' }, { codec: 'h264' }), false,
  'AVI is not an input the remuxer accepts');
is(pvRemuxable({ container: 'mkv' }, { codec: 'mpeg2' }), false,
  'MPEG-2 has no place in an MP4, so rewrapping cannot rescue it');

// --- pvRefused --------------------------------------------------------
reset();
is(pvRefused('mkv'), false, 'a container never seen refused is not refused');
localStorage.nzbfastPvNo = 'mkv,avi';
is(pvRefused('mkv'), true, 'a remembered container is refused');
is(pvRefused('mp4'), false, 'a container outside the remembered list is not refused');
localStorage.nzbfastPvNo = '';
is(pvRefused('mkv'), false, 'an empty store refuses nothing');

// --- pvVerdict: nothing ----------------------------------------------
is(pvVerdict(null).kind, 'nothing', 'no probe result is nothing yet');
is(pvVerdict({ video: [] }).kind, 'nothing', 'no video track is nothing to report');

// --- pvVerdict: plays / try ------------------------------------------
reset();
allow('video/mp4; codecs="avc1.42E01E"');
allow('video/x-matroska; codecs="avc1.42E01E"');
{
  const vd = pvVerdict({ container: 'mkv', video: [{ codec: 'h264' }] });
  is(vd.kind, 'plays', 'a Matroska H.264 the browser admits to plays');
  is(vd.remux, true, 'Matroska H.264 is also remuxable');
  is(vd.alt, -1, 'no alternate audio is chosen when the soundtrack needs no rescue');
  is(vd.a, null, 'a video-only file has no audio track');
}

reset();
allow('video/mp4; codecs="avc1.42E01E"');
{
  const vd = pvVerdict({ container: 'mkv', video: [{ codec: 'h264' }] });
  is(vd.kind, 'try', 'a container the browser will not commit on is a try, not a no');
  is(vd.remux, true, 'the try is still remuxable');
}

reset();
allow('video/mp4; codecs="avc1.42E01E"');
{
  const vd = pvVerdict({ container: 'avi', video: [{ codec: 'h264' }] });
  is(vd.kind, 'try', 'an unproven container is worth trying even when it cannot be remuxed');
  is(vd.remux, false, 'AVI is not remuxable, so the try is a dead end');
}

// --- pvVerdict: nocodec ----------------------------------------------
reset();
{
  const vd = pvVerdict({ container: 'mkv', video: [{ codec: 'h264' }] });
  is(vd.kind, 'nocodec', 'a codec this browser cannot decode is a dead end');
  is(vd.codec, 'h264', 'the dead end names the codec it refused');
  is(vd.v.codec, 'h264', 'the dead end carries the video track');
}
reset();
{
  const vd = pvVerdict({ container: 'mkv', video: [{ codec: 'h264', bit_depth: 10 }] });
  is(vd.kind, 'nocodec',
    'a 10-bit track is refused even when the browser plays 8-bit H.264');
}

// --- pvVerdict: refused container ------------------------------------
reset();
allow('video/mp4; codecs="avc1.42E01E"');
localStorage.nzbfastPvNo = 'mkv';
{
  const vd = pvVerdict({ container: 'mkv', video: [{ codec: 'h264' }] });
  is(vd.kind, 'nocodec', 'a remembered container refusal is a dead end for raw playback');
  is(vd.refused, true, 'the verdict says the container was the reason');
  is(vd.container, 'mkv', 'the refusal names the container');
  is(vd.remux, true, 'but the same bytes are remuxable, which is the rescue');
  is(vd.alt, -1, 'a video-only file still offers no alternate audio');
}

// --- pvVerdict: silent, with the alternate-track rescue --------------
reset();
allow('video/mp4; codecs="avc1.42E01E"');
allow('video/x-matroska; codecs="avc1.42E01E"');
allow('audio/mp4; codecs="mp4a.40.2"');
{
  const vd = pvVerdict({
    container: 'mkv',
    video: [{ codec: 'h264' }],
    audio: [
      { codec: 'ac3', default: true },
      { codec: 'aac' },
    ],
  });
  is(vd.kind, 'silent', 'undecodable default audio on a playable picture is silent');
  is(vd.alt, 1, 'the alternate is the enabled track that does decode');
  is(vd.altCodec, 'aac', 'the alternate names the codec the remuxer should carry');
  is(vd.remux, true, 'the alternate-track rescue needs the remux path');
}

// --- pvVerdict: selection of enabled/default tracks -----------------
reset();
allow('video/mp4; codecs="avc1.42E01E"');
allow('video/x-matroska; codecs="avc1.42E01E"');
allow('audio/mp4; codecs="mp4a.40.2"');
{
  const vd = pvVerdict({
    container: 'mkv',
    video: [{ codec: 'mpeg2', enabled: false }, { codec: 'h264', enabled: true }],
    audio: [{ codec: 'ac3', enabled: false, default: true }, { codec: 'aac', enabled: true }],
  });
  is(vd.kind, 'plays',
    'a disabled video/audio track is not the one the verdict reasons about');
  is(vd.v.codec, 'h264', 'the enabled video track is selected');
  is(vd.a.codec, 'aac', 'the enabled audio track is selected, not the disabled default');
}

reset();
allow('video/mp4; codecs="avc1.42E01E"');
allow('video/x-matroska; codecs="avc1.42E01E"');
allow('audio/mp4; codecs="mp4a.40.2"');
{
  const vd = pvVerdict({
    container: 'mkv',
    video: [{ codec: 'h264' }],
    audio: [{ codec: 'ac3' }, { codec: 'aac', default: true }],
  });
  is(vd.kind, 'plays', 'an enabled default audio track outranks an earlier non-default one');
  is(vd.a.codec, 'aac', 'the default track is the one selected');
}

if (failed) { console.error(failed + ' preview assertion(s) failed'); process.exit(1); }
console.log('preview: all assertions passed');
