// Unit tests for the appearance studio's pure functions
// (`node web/appearance_test.js`).
//
// Same approach as web/fmt_test.js and web/capchip_test.js: no build step
// and no test runner, so this lifts the shipped definitions out of
// web/assets/dashboard/appearance.js rather than keeping a copy that could
// drift from the ones that ship.
//
// What it pins: the WCAG contrast arithmetic behind the readability report
// (the whole point of the accent picker), and the two origin renderers the
// drawer and its row badge share - known tokens, API senders, RSS hosts,
// watchlist detail, and the deliberate empty answer for an unknown token.
const fs = require('fs');

const src = fs.readFileSync(__dirname + '/assets/dashboard/appearance.js', 'utf8');
// The module has no build step, so evaluate its own body with the browser
// globals it touches at load time stubbed. Imports are dropped: the lifted
// functions below either need no import or are handed a stub directly.
const body = src
  .replace(/^import\b[^\n]*\n/gm, '')
  .replace(/^export\s+/gm, '');

const t = (k, d, vars) => String(d)
  .replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars) ? vars[n] : m);
const slotLabel = s => s === 'movie' ? '' : String(s);

const appearance = new Function(
  'document', 'matchMedia', 'localStorage', 't', 'slotLabel', 'window', 'URL',
  body + '\nreturn {relLum,contrastRatio,originLabel,originIcon,' +
  'API_CLIENT_NAMES,ORIGIN_ICON,ARR_ICON};'
)(
  { createElement: () => ({ style: {} }) },
  () => ({ addEventListener() {} }),
  { getItem: () => null, setItem() {}, removeItem() {} },
  t, slotLabel, {}, URL
);

const {
  relLum, contrastRatio, originLabel, originIcon,
  API_CLIENT_NAMES, ORIGIN_ICON, ARR_ICON,
} = appearance;

let failed = 0;
function is(got, want, what) {
  if (got === want) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${JSON.stringify(want)}\n  got      ${JSON.stringify(got)}`);
}
function near(got, want, eps, what) {
  if (Math.abs(got - want) <= eps) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${want} (±${eps})\n  got      ${got}`);
}

// --- WCAG relative luminance -----------------------------------------
// The specified sRGB curve: the endpoints have to be exact, and a mid grey
// has to land on the gamma-corrected figure rather than on 0.5.
is(relLum('#000000'), 0, 'black is luminance 0');
is(relLum('#ffffff'), 1, 'white is luminance 1');
near(relLum('#808080'), 0.2159, 0.001, 'mid grey is gamma-corrected, not 0.5');

// --- contrast ratio ---------------------------------------------------
is(contrastRatio('#000000', '#ffffff'), 21, 'black on white is 21:1');
is(contrastRatio('#ffffff', '#000000'), 21, 'contrast is order-independent');
is(contrastRatio('#4da3ff', '#4da3ff'), 1, 'a colour against itself is 1:1');
near(contrastRatio('#777777', '#ffffff'), 4.478, 0.01,
  'the AA boundary reads as the specified ratio');

// --- originLabel: API senders ----------------------------------------
is(originLabel('arr:sonarr'), 'Sonarr', 'a known API sender gets its proper spelling');
is(originLabel('arr:nzbhydra2'), 'NZBHydra2', 'a sender with digits keeps its name');
is(originLabel('arr:madeup'), 'Madeup', 'an unknown sender is capitalised, not dropped');
is(API_CLIENT_NAMES.sabnzbd, 'SABnzbd', 'the sender table is the one the label reads');

// --- originLabel: RSS -------------------------------------------------
is(originLabel('rss:https://www.example.com/feed.xml'), 'RSS feed (example.com)',
  'an RSS origin names the feed host without www');
is(originLabel('rss:https://tracker.example:8443/rss'), 'RSS feed (tracker.example)',
  'a port is not part of the hostname');
is(originLabel('rss:not a url'), 'RSS feed (not a url)',
  'an unparseable feed URL still renders its raw value');

// --- originLabel: watchlist detail ------------------------------------
is(originLabel('watchlist:S02E03|1080p|Some Title'),
  'your watchlist (Some Title · S02E03 · 1080p)',
  'a watchlist grab reads title-first with slot and quality');
is(originLabel('watchlist:movie|1080p|A Film'),
  'your watchlist (A Film · 1080p)',
  'a film slot renders as nothing rather than "movie"');
is(originLabel('watchlist:'), 'your watchlist',
  'a watchlist grab with no fields still names the watchlist');
is(originLabel('watchlist:S01E01|2160p|'),
  'your watchlist (S01E01 · 2160p)',
  'an empty title field is dropped');
is(originLabel('watchlist:S01E01|2160p|A|B'),
  'your watchlist (A|B · S01E01 · 2160p)',
  'a pipe in the title survives the split because the tail is rejoined');

// --- originLabel: the fixed tokens ------------------------------------
is(originLabel('dashboard'), 'this dashboard', 'the dashboard token reads as a sentence');
is(originLabel('watch'), 'watched folder', 'the watched-folder token reads as a sentence');
is(originLabel('wall'), 'the wall', 'the wall token reads as a sentence');
is(originLabel('spot'), 'a Spotnet post', 'the Spotnet token reads as a sentence');
is(originLabel('indexer'), 'an indexer search', 'the indexer token reads as a sentence');
is(originLabel('refeed'), 'a download that contained it', 'the refeed token reads as a sentence');
is(originLabel('failure-link'), 'automatic replacement for a failed download',
  'the failure-link token reads as a sentence');
is(originLabel('something-new'), '', 'an unknown token renders as nothing, not as itself');
is(originLabel(''), '', 'an empty token renders as nothing');

// --- originIcon -------------------------------------------------------
is(originIcon('watch'), 'i-o-folder', 'a watched-folder job gets its glyph');
is(originIcon('rss:https://example.com'), 'i-o-rss', 'an RSS job gets the feed glyph');
is(originIcon('arr:sonarr'), 'i-o-tv', 'Sonarr gets the TV shape');
is(originIcon('arr:radarr'), 'i-o-film', 'Radarr gets the film shape');
is(originIcon('arr:unknown'), 'i-o-app', 'an unknown sender falls back to the API glyph');
is(originIcon('dashboard'), '', 'a dashboard job gets no glyph');
is(originIcon(''), '', 'an empty origin gets no glyph');
is(originIcon('something-new'), '', 'an unknown token gets no glyph');
is(originIcon('refeed'), '', 'refeed is deliberately absent from the icon table');
is(originIcon('arr:'), 'i-o-app', 'an empty sender still falls back to the API glyph');
is(ORIGIN_ICON['failure-link'], 'i-o-retry', 'the failure-link glyph is the retry mark');
is(ARR_ICON.curl, 'i-o-term', 'the sender icon table is the one the renderer reads');

if (failed) { console.error(failed + ' appearance assertion(s) failed'); process.exit(1); }
console.log('appearance: all assertions passed');
