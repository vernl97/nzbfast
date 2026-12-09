// Declarative event dispatcher for static & dynamic dashboard controls (strict CSP).
import { registerShellHandlers } from './events-shell.js';
import { registerSettingsHandlers } from './events-settings.js';
import { registerContentHandlers } from './events-content.js';
import { registerQueueHandlers } from './events-queue.js';

const STATIC_HANDLERS = {};
function regStatic(ev, id, fn){ (STATIC_HANDLERS[ev] ||= Object.create(null))[id] = fn; }
const DYN_ACTIONS = Object.create(null);
function parseArgs(el, attr){
  const raw = el && el.dataset ? el.dataset[attr] : '';
  if(!raw) return [];
  try{ return JSON.parse(raw); }catch(_){ return []; }
}

export function init_events(){
  registerShellHandlers(regStatic, DYN_ACTIONS);
  registerSettingsHandlers(regStatic, DYN_ACTIONS);
  registerContentHandlers(regStatic, DYN_ACTIONS);
  registerQueueHandlers(regStatic, DYN_ACTIONS);

  // Capture-phase broken-image handler for browse thumbnails (replaces inline onerror=)
  document.addEventListener('error', e => {
    const img = e.target;
    if(img && img.tagName === 'IMG' && img.classList.contains('rowart')) img.classList.add('gone');
  }, true);

  // Delegated bubbling events for both static (data-sh-*) and dynamic (data-act / data-ev-*) controls
  const BUBBLE_MAP = [
    ['click',       'shClick',       'act',        'args'],
    ['change',      'shChange',      'evChange',   'changeArgs'],
    ['input',       'shInput',       'evInput',    'inputArgs'],
    ['keydown',     'shKeydown',     'evKeydown',  'keydownArgs'],
    ['dblclick',    'shDblclick',    'evDblclick', 'dblclickArgs'],
    ['contextmenu', 'shContextmenu', 'ctx',        'ctxArgs'],
  ];

  for(const [evName, shKey, dynKey, argsKey] of BUBBLE_MAP){
    const shAttr = 'data-sh-' + evName;
    const dynAttr = evName === 'click' ? 'data-act'
      : evName === 'contextmenu' ? 'data-ctx'
      : 'data-ev-' + evName;
    document.addEventListener(evName, event => {
      // Walk up from event.target so nested handlers (e.g. button inside tr) run in natural bubble order
      let cur = event.target;
      while(cur && cur.nodeType === 1){
        const hasDyn = cur.hasAttribute(dynAttr);
        const hasSh = cur.hasAttribute(shAttr);
        if(hasDyn){
          if(cur.dataset.stop) event.stopPropagation();
          const fn = DYN_ACTIONS[cur.dataset[dynKey]];
          if(fn){
            const ret = fn.call(cur, event, parseArgs(cur, argsKey));
            if(ret === false) event.preventDefault();
          }
          if(cur.dataset.stop) return;
        }
        if(hasSh){
          const map = STATIC_HANDLERS[evName];
          const fn = map && map[cur.dataset[shKey]];
          if(fn){
            const ret = fn.call(cur, event);
            if(ret === false) event.preventDefault();
          }
        }
        if(event.cancelBubble) return;
        cur = cur.parentElement;
      }
    });
  }

  // Non-bubbling static events (toggle, error, seeking) bound directly to their elements
  for(const evName of ['toggle', 'error', 'seeking']){
    const map = STATIC_HANDLERS[evName];
    if(!map) continue;
    const attr = 'data-sh-' + evName;
    const key = 'sh' + evName[0].toUpperCase() + evName.slice(1);
    document.querySelectorAll('[' + attr + ']').forEach(node => {
      const fn = map[node.dataset[key]];
      if(fn) node.addEventListener(evName, event => {
        const ret = fn.call(node, event);
        if(ret === false) event.preventDefault();
      });
    });
  }
}

