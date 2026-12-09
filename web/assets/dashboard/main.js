// Entry point for / (nzbfast dashboard, strict CSP ES module graph).
import { initSoundHooks } from '../shared/sound.js';
import { init_events } from './events.js';
import { init_env } from './env.js';
import { init_core } from './core.js';
import { init_charts } from './charts.js';
import { init_queue_history } from './history.js';
import { init_indexer_logs } from './indexer-logs.js';
import { init_appearance } from './appearance.js';
import { init_actions } from './queue-actions.js';
import { init_modals } from './modals.js';
import { init_ladder } from './ladder.js';
import { init_upload } from './upload.js';
import { init_settings } from './settings.js';
import { init_servers_diag } from './setup.js';
import { init_layout } from './layout.js';
import { init_boot } from './boot.js';
import { installSync } from './layout.js';

// Hydrate [data-hide] markers into CSSOM display:none before first render
/** @type {NodeListOf<HTMLElement>} */
const hiddenNodes = document.querySelectorAll('[data-hide]');
hiddenNodes.forEach(node => {
  node.style.display = 'none';
  node.removeAttribute('data-hide');
});
initSoundHooks();
Object.assign(window, { installSync });
init_events();
init_env();
init_core();
init_charts();
init_queue_history();
init_indexer_logs();
init_appearance();
init_actions();
init_modals();
init_ladder();
init_upload();
init_settings();
init_servers_diag();
init_layout();
init_boot();
