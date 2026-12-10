import { archiveScreen } from './archive-screen.js';
import { initControls } from './controls.js';
import { dataScreen } from './data-screen.js';
import { devComponents } from './dev-components.js';
import { exportScreen } from './export-screen.js';
import { getDb } from './db.js';
import { migrateArchive } from './id-migration.js';
import { feedScreen } from './feed-screen.js';
import { initGridOverlay } from './grid-overlay.js';
import { addScreen, editScreen } from './negative-form.js';
import { negativeScreen } from './negative-screen.js';
import { buildThumbnails } from './previews.js';
import { initPwa } from './pwa.js';
import { queueScreen } from './queue-screen.js';
import { rollLoadScreen } from './roll-load-screen.js';
import { rollScreen } from './roll-screen.js';
import { searchScreen } from './search-screen.js';
import { initRouter } from './router.js';
import { shootScreen } from './shoot-screen.js';
import { timerScreen } from './timer-screen.js';
import { syncScreen } from './sync-screen.js';

const THUMBNAILS_DELAY_MS = 3000;

async function init() {
  initControls();
  // Older data moves to the current naming system before any screen reads it
  await getDb().then(migrateArchive).catch((error) => console.warn('ID migration failed, tried again next time:', error));
  initRouter({
    feed: feedScreen,
    archive: archiveScreen,
    add: addScreen,
    shoot: shootScreen,
    'shoot/load': rollLoadScreen,
    'shoot/sync': syncScreen,
    timer: timerScreen,
    queue: queueScreen,
    'roll/:id': rollScreen,
    'negative/:id': negativeScreen,
    'negative/:id/edit': editScreen,
    search: searchScreen,
    export: exportScreen,
    data: dataScreen,
    'dev/components': devComponents,
  });
  initPwa();
  initGridOverlay();
  // Thumbnails for previews that arrived without them (a merge or restore), after the first screen is up
  setTimeout(() => getDb().then(buildThumbnails).catch(() => {}), THUMBNAILS_DELAY_MS);
}

init();
