// Safe DOM construction helpers shared across dashboard, wall, and login.
// Zero .innerHTML / .outerHTML / insertAdjacentHTML / inline on*= / style= attrs.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg', 'use', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'defs', 'title',
]);

/**
 * Structural view of the HTML element properties the allowlisted markup can set.
 * @typedef {HTMLElement & {
 *   checked?: boolean,
 *   disabled?: boolean,
 *   selected?: boolean,
 *   multiple?: boolean,
 *   open?: boolean,
 *   readOnly?: boolean,
 *   required?: boolean,
 *   value?: string,
 * }} RichHtmlElement
 */

/**
 * Apply CSSOM properties safely (allowed under strict CSP `style-src 'self'`).
 * Never touches `cssText` or `style` HTML attributes.
 */
export function applyStyle(node, styleObj) {
  if (!styleObj || !node || !node.style) return;
  for (const [k, v] of Object.entries(styleObj)) {
    if (v == null || v === false) continue;
    if (k.startsWith('--')) {
      node.style.setProperty(k, String(v));
    } else if (k.includes('-')) {
      node.style.setProperty(k, String(v));
    } else {
      node.style[k] = String(v);
    }
  }
}

function appendChildSafe(parent, child) {
  if (child == null || child === false || child === true) return;
  if (Array.isArray(child)) {
    for (const c of child) appendChildSafe(parent, c);
    return;
  }
  if (typeof child === 'string' || typeof child === 'number') {
    parent.appendChild(document.createTextNode(String(child)));
    return;
  }
  parent.appendChild(child);
}

/**
 * Create a DOM (or SVG) element with attributes, CSSOM styles, event listeners,
 * and children. Rejects inline `on*` string attributes and `style` string attributes.
 */
export function el(tag, props, ...children) {
  const isSvg = SVG_TAGS.has(tag);
  const node = isSvg
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag);

  if (props && typeof props === 'object') {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'className' || k === 'class') {
        if (isSvg) node.setAttribute('class', String(v));
        else node.className = String(v);
      } else if (k === 'text' || k === 'textContent') {
        node.textContent = String(v);
      } else if (k === 'style' && typeof v === 'object') {
        applyStyle(node, v);
      } else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv != null && dv !== false) node.dataset[dk] = String(dv);
        }
      } else if (k === 'on' && typeof v === 'object') {
        for (const [ev, fn] of Object.entries(v)) {
          if (typeof fn === 'function') node.addEventListener(ev, fn);
        }
      } else if (k === 'attrs' && typeof v === 'object') {
        for (const [ak, av] of Object.entries(v)) {
          if (av == null || av === false) continue;
          if (/^on/i.test(ak) || ak.toLowerCase() === 'style') continue;
          node.setAttribute(ak, av === true ? '' : String(av));
        }
      } else if (k === 'htmlFor') {
        node.htmlFor = String(v);
      } else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'hidden' || k === 'readOnly' || k === 'required' || k === 'open') {
        node[k] = Boolean(v);
      } else if (k === 'value') {
        node.value = String(v);
      } else if (k === 'tabIndex' || k === 'colSpan' || k === 'rowSpan') {
        node[k] = v;
      } else if (k.startsWith('aria-') || k.startsWith('data-') || isSvg || k === 'role' || k === 'viewBox' || k === 'focusable') {
        node.setAttribute(k, v === true ? '' : String(v));
      } else if (/^on/i.test(k) || k === 'style') {
        // Never allow inline event or style string attributes.
        continue;
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  for (const child of children) appendChildSafe(node, child);
  return node;
}

export function frag(...children) {
  const f = document.createDocumentFragment();
  for (const child of children) appendChildSafe(f, child);
  return f;
}

export function txt(s) {
  return document.createTextNode(s == null ? '' : String(s));
}

export function clear(node) {
  if (node) node.replaceChildren();
}

export function setChildren(node, ...children) {
  if (!node) return;
  const f = frag(...children);
  node.replaceChildren(f);
}

export function setHidden(node, hidden) {
  if (!node) return;
  node.classList.toggle('u-hide', Boolean(hidden));
}

/**
 * Reusable sprite icon node (glyphs live in web/assets/shared/icons.svg).
 */
export function svgIcon(id, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls ? `ic ${cls}` : 'ic');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.appendChild(use);
  return svg;
}

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  middot: '\u00b7',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  times: '\u00d7',
  rarr: '\u2192',
};

export function decodeEntities(s) {
  if (!s || !s.includes('&')) return s || '';
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X'
        ? parseInt(code.slice(2), 16)
        : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, code) ? ENTITIES[code] : m;
  });
}

export function isSafeHref(href) {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  return /^https?:\/\//i.test(trimmed);
}

const SAFE_RICH_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'code', 'kbd', 'bdi', 'br', 'span', 'a', 'p', 'ul', 'li', 'small', 'mark', 'sub', 'sup',
]);
const VOID_TAGS = new Set(['br']);

/**
 * Parse a small allowlisted rich-text HTML string (such as `data-i18n-html`
 * catalogue strings) into real DOM nodes without touching `.innerHTML`.
 * Disallowed tags (e.g. `<script>`, `<img>`, `<hex>`) are treated as literal
 * text rather than executable markup; only safe `href` and `class` attributes
 * are kept.
 */
export function parseRichNodes(html, doc = document) {
  const root = doc.createDocumentFragment();
  /** @type {(DocumentFragment|Element)[]} */
  const stack = [root];
  const src = String(html ?? '');
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*)?)\s*(\/?)>/g;
  let last = 0;
  let m;

  while ((m = tagRe.exec(src)) !== null) {
    if (m.index > last) {
      stack[stack.length - 1].appendChild(doc.createTextNode(decodeEntities(src.slice(last, m.index))));
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] || '';
    const selfClose = m[4] === '/' || VOID_TAGS.has(tag);

    if (!SAFE_RICH_TAGS.has(tag)) {
      // Unknown or disallowed tag: keep literally as harmless text.
      stack[stack.length - 1].appendChild(doc.createTextNode(decodeEntities(m[0])));
      last = tagRe.lastIndex;
      continue;
    }

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        const open = /** @type {Element} */ (stack[i]);
        if (open.tagName && open.tagName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
      }
    } else {
      const node = doc.createElement(tag);
      if (rawAttrs.trim()) {
        const attrRe = /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(rawAttrs)) !== null) {
          const aname = am[1].toLowerCase();
          const aval = decodeEntities(am[2] ?? am[3] ?? am[4] ?? '');
          if (tag === 'a' && aname === 'href' && isSafeHref(aval)) {
            node.setAttribute('href', aval);
            if (/^https?:\/\//i.test(aval.trim())) {
              node.setAttribute('target', '_blank');
              node.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (aname === 'class' && /^[a-zA-Z0-9_\-\s]+$/.test(aval)) {
            node.setAttribute('class', aval);
          } else if (aname === 'target' && tag === 'a' && aval === '_blank') {
            node.setAttribute('target', '_blank');
            node.setAttribute('rel', 'noopener noreferrer');
          } else if (aname === 'title') {
            node.setAttribute('title', aval);
          }
        }
      }
      stack[stack.length - 1].appendChild(node);
      if (!selfClose) stack.push(node);
    }
    last = tagRe.lastIndex;
  }

  if (last < src.length) {
    stack[stack.length - 1].appendChild(doc.createTextNode(decodeEntities(src.slice(last))));
  }
  return root;
}

export function renderSafeHtml(parent, html) {
  if (!parent) return;
  parent.replaceChildren(parseRichNodes(html, parent.ownerDocument || document));
}

const UI_HTML_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'br', 'button', 'canvas', 'caption', 'code', 'col', 'colgroup',
  'dd', 'details', 'div', 'dl', 'dt', 'em', 'fieldset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'img', 'input', 'kbd', 'label', 'legend', 'li', 'mark', 'ol', 'optgroup',
  'option', 'p', 'pre', 'progress', 's', 'section', 'select', 'small', 'source', 'span',
  'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'textarea', 'tfoot', 'th',
  'thead', 'time', 'tr', 'u', 'ul', 'video', 'wbr',
]);

const UI_VOID_TAGS = new Set(['br', 'col', 'hr', 'img', 'input', 'source', 'wbr']);

const UI_SVG_TAGS = new Set([
  'svg', 'use', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'defs', 'title',
]);

const SVG_ATTR_CASE = {
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  strokewidth: 'stroke-width',
  strokelinecap: 'stroke-linecap',
  strokelinejoin: 'stroke-linejoin',
};

const SAFE_CSS_PROPS = new Set([
  'align-items', 'align-self', 'background', 'background-color', 'border', 'border-bottom',
  'border-color', 'border-left', 'border-radius', 'border-right', 'border-top', 'bottom',
  'box-sizing', 'color', 'cursor', 'display', 'flex', 'flex-basis', 'flex-direction',
  'flex-grow', 'flex-shrink', 'flex-wrap', 'font-family', 'font-size', 'font-variant-numeric',
  'font-weight', 'gap', 'grid-column', 'grid-template-columns', 'height', 'justify-content',
  'left', 'letter-spacing', 'line-height', 'margin', 'margin-bottom', 'margin-inline-end',
  'margin-inline-start', 'margin-left', 'margin-right', 'margin-top', 'max-height',
  'max-width', 'min-height', 'min-width', 'opacity', 'overflow', 'overflow-x', 'overflow-y',
  'padding', 'padding-bottom', 'padding-left', 'padding-right', 'padding-top', 'pointer-events',
  'position', 'right', 'text-align', 'text-decoration', 'text-overflow', 'text-transform',
  'top', 'transform', 'vertical-align', 'visibility', 'white-space', 'width', 'word-break',
  'z-index',
]);

const BOOL_ATTRS = new Set([
  'checked', 'disabled', 'selected', 'multiple', 'hidden', 'open', 'readonly', 'required',
  'autofocus', 'controls', 'muted', 'playsinline',
]);

export function applySafeCssDecl(node, declStr) {
  if (!node || !node.style || !declStr) return;
  for (const part of String(declStr).split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!val) continue;
    if (!prop.startsWith('--') && !SAFE_CSS_PROPS.has(prop)) continue;
    if (/url\s*\(|expression\s*\(|@import|javascript:/i.test(val)) continue;
    node.style.setProperty(prop, val);
  }
}

export function isSafeSrc(url) {
  if (typeof url !== 'string') return false;
  const t = url.trim();
  if (!t) return false;
  if (t.startsWith('/') || t.startsWith('./') || t.startsWith('../')) return true;
  if (/^https?:\/\//i.test(t) || /^blob:/i.test(t)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);/i.test(t)) return true;
  return false;
}

/**
 * Parse allowlisted UI markup into real DOM nodes without touching `.innerHTML`,
 * `.outerHTML`, `insertAdjacentHTML`, or `DOMParser`.
 *
 * Security invariants enforced on every node:
 *  - Only allowlisted HTML & SVG UI tags are created (`<script>`, `<style>`,
 *    `<iframe>`, `<object>`, `<embed>`, etc. are rejected).
 *  - All inline `on*` event handler attributes and `style` attributes are dropped.
 *  - `href`/`src` values are validated against safe URL schemes.
 *  - `data-s="..."` declarations are applied via allowlisted CSSOM `setProperty`
 *    (strict CSP `style-src 'self'` compliant).
 */
export function parseMarkupNodes(markup, doc = document) {
  const root = doc.createDocumentFragment();
  /** @type {{node: DocumentFragment|Element, tag: string, svg: boolean}[]} */
  const stack = [{ node: root, tag: '#root', svg: false }];
  const src = String(markup ?? '');
  const tokenRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+(?:[^"'<>]|"[^"]*"|'[^']*')*)?)\s*(\/?)>/g;
  let last = 0;
  let m;

  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > last) {
      const text = decodeEntities(src.slice(last, m.index));
      const top = stack[stack.length - 1];
      top.node.appendChild(doc.createTextNode(text));
    }
    if (m[0].startsWith('<!--')) {
      last = tokenRe.lastIndex;
      continue;
    }

    const isClose = m[1] === '/';
    const rawTag = m[2];
    const tag = rawTag.toLowerCase();
    const rawAttrs = m[3] || '';
    const selfClose = m[4] === '/' || UI_VOID_TAGS.has(tag);
    const parentSvg = stack[stack.length - 1].svg;
    const isSvg = tag === 'svg' || (parentSvg && UI_SVG_TAGS.has(tag));

    if (!isSvg && !UI_HTML_TAGS.has(tag)) {
      last = tokenRe.lastIndex;
      continue;
    }

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      last = tokenRe.lastIndex;
      continue;
    }

    const node = isSvg
      ? doc.createElementNS(SVG_NS, tag)
      : doc.createElement(tag);

    if (rawAttrs.trim()) {
      const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const origName = am[1];
        const aname = origName.toLowerCase();
        const hasVal = am[2] !== undefined || am[3] !== undefined || am[4] !== undefined;
        const aval = hasVal ? decodeEntities(am[2] ?? am[3] ?? am[4] ?? '') : '';

        // Strict CSP & XSS guard: never attach inline handlers or style attributes.
        if (aname.startsWith('on') || aname === 'style' || aname === 'srcdoc') continue;

        if (aname === 'data-s') {
          applySafeCssDecl(node, aval);
          continue;
        }
        if (aname === 'href') {
          if (isSvg && aval.startsWith('#')) {
            node.setAttribute('href', aval);
          } else if (!isSvg && isSafeHref(aval)) {
            node.setAttribute('href', aval);
          }
          continue;
        }
        if (aname === 'src') {
          if (isSafeSrc(aval)) node.setAttribute('src', aval);
          continue;
        }
        if (!isSvg && BOOL_ATTRS.has(aname)) {
          const h = /** @type {RichHtmlElement} */ (node);
          h.setAttribute(aname, '');
          if (aname === 'checked') h.checked = true;
          else if (aname === 'disabled') h.disabled = true;
          else if (aname === 'selected') h.selected = true;
          else if (aname === 'multiple') h.multiple = true;
          else if (aname === 'hidden') h.hidden = true;
          else if (aname === 'open') h.open = true;
          else if (aname === 'readonly') h.readOnly = true;
          else if (aname === 'required') h.required = true;
          continue;
        }
        const finalName = isSvg ? (SVG_ATTR_CASE[aname] || origName) : aname;
        node.setAttribute(finalName, aval);
        if (!isSvg && aname === 'value' && (tag === 'input' || tag === 'option')) {
          /** @type {RichHtmlElement} */ (node).value = aval;
        }
      }
    }

    stack[stack.length - 1].node.appendChild(node);
    if (!selfClose) {
      stack.push({ node, tag, svg: isSvg });
    }
    last = tokenRe.lastIndex;
  }

  if (last < src.length) {
    stack[stack.length - 1].node.appendChild(doc.createTextNode(decodeEntities(src.slice(last))));
  }
  return root;
}

export function mountMarkup(parent, markup) {
  if (!parent) return;
  if (!markup) {
    parent.replaceChildren();
    return;
  }
  parent.replaceChildren(parseMarkupNodes(markup, parent.ownerDocument || document));
}

export function appendMarkup(parent, markup) {
  if (!parent || !markup) return;
  parent.appendChild(parseMarkupNodes(markup, parent.ownerDocument || document));
}

/**
 * Reconcile a `<tbody>` against a keyed list of rows, reusing the exact DOM
 * nodes whose markup did not change. `items` is `[{ key, html }]` where each
 * `html` is a single `<tr>` parsed by the same CSP-safe allowlist parser as
 * `mountMarkup` (so no `.innerHTML`, and no `<table>` wrapper is needed:
 * rows are built as nodes, never handed to the HTML table parser).
 *
 * Reuse is what preserves the things a full repaint destroys: focus and the
 * caret in a row control, `:hover`, a text selection being dragged, and an
 * open `<details>` in a drawer row. A changed row is re-parsed, and rows are
 * moved with `insertBefore` only when they are out of place.
 *
 * The reconcile key lives on `dataset.rk`, stamped here on every node this
 * function owns; `__rkHtml` remembers the markup a node was built from.
 */
export function reconcileRows(tbody, items) {
  if (typeof tbody === 'string') {
    tbody = typeof document === 'undefined' ? null : document.getElementById(tbody);
  }
  if (!tbody || !Array.isArray(items)) return;
  // `setHtml`'s change cache is per element, keyed on the whole markup
  // string. This function now owns the tbody, so a stale cache entry would
  // make the next `setHtml` call skip a rebuild that is actually needed.
  if (tbody.__h !== undefined) delete tbody.__h;
  const doc = tbody.ownerDocument || document;
  const existing = new Map();
  for (const child of Array.from(tbody.children)) {
    const k = child.dataset && child.dataset.rk;
    if (k) existing.set(k, child);
  }
  const keep = new Set();
  const kept = new Map();
  let cursor = tbody.firstElementChild;
  for (const item of items) {
    if (!item || item.key == null) continue;
    const key = String(item.key);
    if (keep.has(key)) continue;
    keep.add(key);
    const html = item.html == null ? '' : String(item.html);
    let node = existing.get(key);
    if (!node || node.__rkHtml !== html) {
      node = parseMarkupNodes(html, doc).firstElementChild;
      if (!node) continue;
      node.dataset.rk = key;
      node.__rkHtml = html;
    }
    kept.set(key, node);
    if (node === cursor) cursor = cursor.nextElementSibling;
    else tbody.insertBefore(node, cursor);
  }
  // Anything still in the tbody that this render did not claim is gone from
  // the list (a finished job, a filtered row, a closed drawer) - and so is
  // the superseded node of a key that was re-parsed above.
  for (const child of Array.from(tbody.children)) {
    const k = child.dataset && child.dataset.rk;
    if (!k || kept.get(k) !== child) child.remove();
  }
}

export function replaceWithMarkup(target, markup) {
  if (!target || !target.parentNode) return;
  target.replaceWith(parseMarkupNodes(markup, target.ownerDocument || document));
}

