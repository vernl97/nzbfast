// Canonical byte, rate, and title formatters shared across UI and tests.
//
// UX §14 invariant:
// - 1024-based release sizes (`fmtMB`, `fmtSize`) ALWAYS label MiB / GiB / TiB.
// - 1000-based machine readouts (`fmtBytes`, `fmtGB`) ALWAYS label MB / GB / TB.
// - `rateParts` is canonical alongside crates/nzbtray and macapp StatusItem.

export const UNIT_EN = {
  MB: 'MB',
  GB: 'GB',
  TB: 'TB',
  MiB: 'MiB',
  GiB: 'GiB',
  TiB: 'TiB',
  MBs: 'MB/s',
  GBs: 'GB/s',
  Mbs: 'Mb/s',
  Gbs: 'Gb/s',
};

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escA(s) {
  return esc(s);
}

export function createFormatters({ unit, num, getUnitBits }) {
  const u = unit || (k => UNIT_EN[k]);
  const n = num || ((v, d) => Number(v).toFixed(d));
  const bitsFlag = getUnitBits || (() => false);

  function rateParts(mbps, bits) {
    mbps = mbps || 0;
    if (bits === undefined) bits = bitsFlag();
    if (bits) {
      const mb = mbps * 8;
      return mb >= 1000
        ? { v: mb / 1000, u: u('Gbs'), d: 2 }
        : { v: mb, u: u('Mbs'), d: 0 };
    }
    return mbps >= 1000
      ? { v: mbps / 1000, u: u('GBs'), d: 2 }
      : { v: mbps, u: u('MBs'), d: 0 };
  }

  function fmtRate(mbps, bits) {
    const p = rateParts(mbps, bits);
    return n(p.v, p.d) + ' ' + p.u;
  }

  function fmtBytes(bytes) {
    if (bytes >= 1e12) return n(bytes / 1e12, 2) + ' ' + u('TB');
    if (bytes >= 1e9) return n(bytes / 1e9, 1) + ' ' + u('GB');
    return n(bytes / 1e6, 0) + ' ' + u('MB');
  }

  function fmtMB(mb) {
    const v = typeof mb === 'number' ? mb : parseFloat(mb);
    if (!isFinite(v)) return '-';
    if (v >= 1048576) return n(v / 1048576, 2) + ' ' + u('TiB');
    if (v >= 1024) return n(v / 1024, 2) + ' ' + u('GiB');
    return n(v, v >= 10 ? 1 : 2) + ' ' + u('MiB');
  }

  function fmtSize(bytes) {
    return isFinite(bytes) ? fmtMB(bytes / 1048576) : '-';
  }

  function fmtGB(b) {
    return b >= 1e12
      ? n(b / 1e12, 2) + ' ' + u('TB')
      : b >= 1e9
        ? n(b / 1e9, 2) + ' ' + u('GB')
        : n(b / 1e6, 1) + ' ' + u('MB');
  }

  return { rateParts, fmtRate, fmtBytes, fmtMB, fmtSize, fmtGB };
}

export function cleanTitle(raw) {
  if (!raw) return '';
  const s = String(raw).trim().replace(/\.nzb$/i, '').trim();
  const norm = x => x.replace(/[._]+/g, ' ').replace(/[\s\-(\[]+$/, '').replace(/\s+/g, ' ').trim();
  let m = s.match(/^(.+?)[\s._-]+(S\d{1,2}E\d{1,3}(?:[-–]?E\d{1,3})*)(?=[\s._-]|$)/i);
  if (m) {
    let show = norm(m[1]);
    const ym = show.match(/^(.+?)\s+(?:\(?(19\d\d|20\d\d)\)?)$/);
    if (ym && ym[1].trim()) show = `${ym[1].trim()} (${ym[2]})`;
    return `${show} \u00b7 ${m[2].toUpperCase()}`;
  }
  m = s.match(/^(.+?)[\s._-]+(19\d\d|20\d\d)[.\s_-](\d{2})[.\s_-](\d{2})(?=[\s._-]|$)/);
  if (m) {
    const show = norm(m[1]);
    if (show) return `${show} \u00b7 ${m[2]}-${m[3]}-${m[4]}`;
  }
  m = s.match(/^(.+?)[\s._-]+S(\d{1,2})(?=[\s._-]+(?:2160p|1080p|720p|480p|WEB|BluRay|HDTV|DVDRip|REMUX|COMPLETE|x264|x265|H\.?264|H\.?265|HEVC|AV1|PROPER|REPACK|MULTI)|$)/i);
  if (m) {
    const show = norm(m[1]);
    if (show) return `${show} \u00b7 S${m[2]}`;
  }
  m = s.match(/^(.+?)\s*\((19\d\d|20\d\d)\)/);
  if (m) {
    const title = norm(m[1]);
    if (title) return `${title} (${m[2]})`;
  }
  const techRe = /^(?:2160p|1080p|720p|480p|4K|UHD|WEB|BluRay|BDRip|BRRip|HDTV|DVDRip|REMUX|MULTI|x264|x265|H\.?264|H\.?265|HEVC|AV1|AAC|AC3|DDP|DTS|Atmos|TrueHD|HDR|DV|PROPER|REPACK|INTERNAL|EXTENDED|DIRECTORS|UNRATED|HYBRID|MA|IMAX)/i;
  const yrs = [];
  const yre = /[\s._-]+(19\d\d|20\d\d)(?=[\s._-]|$)/g;
  let ym;
  while ((ym = yre.exec(s)) !== null) {
    yrs.push({ yr: ym[1], at: ym.index, after: s.slice(ym.index + ym[0].length).replace(/^[\s._-]+/, '') });
  }
  const pick = yrs.find(y => techRe.test(y.after)) || (yrs.length ? yrs[yrs.length - 1] : null);
  if (pick && pick.at > 0) {
    const title = norm(s.slice(0, pick.at));
    if (title) return `${title} (${pick.yr})`;
  }
  return norm(s) || raw;
}
