import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { makeInitialStock, readAquariumSettings, readSession, readStock, readViewer } from './specimen-storage.js?v=ec670c790600';
import { mountAquarium } from './aquarium-live.js?v=35989b3e6740';
import { previewStock } from './specimen-preview.js?v=1965e419e385';
import { demoResearcher, mountResearcherProfile, researcherFromSettings } from './researcher-profile.js?v=c620ba858068';
import { mountSpecimenPhotos } from './viewer-photos.js?v=c4eb0e336c5c';

const aquarium = document.querySelector('.aquarium');
const tankView = document.getElementById('tank-view');
const title = document.getElementById('tank-owner-title');
const plate = document.getElementById('tank-plate-frame');
const loading = document.getElementById('tank-loading');
const viewerStatus = document.getElementById('tank-viewer-status');
const controls = document.getElementById('tank-controls');
const fullscreenButton = document.getElementById('tank-fullscreen');
const pageFillButton = document.getElementById('tank-page-fill');
const feedButton = document.getElementById('tank-feed');
// Where the screen itself cannot be taken over, as on an iPhone, filling the page is the only way to enlarge.
fullscreenButton.hidden = !(document.fullscreenEnabled && tankView.requestFullscreen);
const fullscreenExit = document.getElementById('tank-fullscreen-exit');
const photoAdd = document.getElementById('photo-add');
const catalogLink = document.getElementById('catalog-link');
const mineLink = document.getElementById('mine-link');
const signIn = document.getElementById('tank-sign-in');
const menu = document.getElementById('tank-menu');
const menuToggle = menu.querySelector('summary');
const tankButtons = [...controls.querySelectorAll('.tank-selector button')];
const arrival = document.getElementById('tank-arrival');
const arrivalMessage = document.getElementById('arrival-message');
const arrivalDetails = document.getElementById('arrival-details');
const initialParams = new URLSearchParams(location.search);
const viewerToken = new URLSearchParams(location.hash.slice(1)).get('view');
const isViewer = viewerToken !== null;
const isPreview = !isViewer && initialParams.get('preview') === 'aquarium';
const editorSession = isViewer || isPreview ? null : await readSession().catch(() => null);
const isEditor = editorSession?.authenticated === true;
const isExample = !isViewer && !isEditor;
const showEditorLogin = isExample && !isPreview;
const viewerHash = isViewer ? '#' + new URLSearchParams({ view: viewerToken }) : '';
const specimenPhotos = mountSpecimenPhotos(viewerToken, tankView, { example: isExample });
const researcherProfile = mountResearcherProfile(document.getElementById('tank-researcher'), {
  anchor: tankView,
});
if (isExample) researcherProfile.show(demoResearcher);
const defaultTitle = 'My Aquadex';
let pendingArrival = isEditor ? initialParams.get('added') : null;
let highlighted;
const { tanks, renderStock, refresh, specimenName, feed } = mountAquarium(aquarium, {
  readOnly: !isEditor,
  photos: specimenPhotos,
  specimenHref: specimenPhotos.specimenHref,
});
for (const { scene } of tanks) {
  const background = scene.querySelector('.scene-background');
  scene.style.setProperty('--tank-art', `url("${background.src}")`);
}
if (!isEditor) {
  catalogLink.classList.add('pixel-outline', 'pixel-icon-button');
  catalogLink.setAttribute('aria-label', '표본 도감');
  catalogLink.title = '표본 도감';
  catalogLink.replaceChildren(catalogLink.querySelector('.icon-book'));
  menu.replaceWith(catalogLink);
} else {
  // An editor's menu comes after the researcher, just before the view buttons.
  document.getElementById('tank-researcher').after(menu);
  setupSiteMenu(menu);
  for (const link of [catalogLink, photoAdd, mineLink]) {
    link.addEventListener('click', () => { menu.open = false; });
  }
  menu.hidden = false;
}
if (isViewer) {
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
}
let selected = 0;
let stockRevision = 0;
let changingFullscreen = false;
function selectTank(index, updateLocation = false) {
  if (updateLocation && selected !== index) dismissArrival();
  selected = index;
  const tank = tanks[selected];
  const catalogParams = new URLSearchParams({ from: tank.key });
  if (isExample) catalogParams.set('preview', 'catalog');
  catalogLink.href = 'lab.html?' + catalogParams + viewerHash;
  if (isEditor) {
    mineLink.href = 'mine.html?' + catalogParams;
    photoAdd.href = 'convert.html?' + new URLSearchParams({ water: tank.key, from: tank.key });
  }
  if (showEditorLogin) signIn.href = 'mine.html?from=' + tank.key;
  if (updateLocation) {
    const url = new URL(location.href);
    url.searchParams.set('tank', tank.key);
    if (!pendingArrival) url.searchParams.delete('added');
    history.replaceState(null, '', url);
  }
  for (const [position, candidate] of tanks.entries()) candidate.scene.hidden = position !== selected;
  for (const button of tankButtons) button.setAttribute('aria-pressed', String(button.dataset.tank === tank.key));
  refresh();
}

for (const [index, button] of tankButtons.entries()) {
  button.addEventListener('click', () => {
    selectTank(tanks.findIndex(tank => tank.key === button.dataset.tank), true);
  });
  button.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    tankButtons[(index + offset + tankButtons.length) % tankButtons.length].focus();
  });
}

let fullscreenExitTimeout;

function hideFullscreenExit() {
  clearTimeout(fullscreenExitTimeout);
  delete tankView.dataset.showFullscreenExit;
}

function revealFullscreenExit() {
  if (!tankView.dataset.expanded) return;
  tankView.dataset.showFullscreenExit = '';
  clearTimeout(fullscreenExitTimeout);
  fullscreenExitTimeout = setTimeout(hideFullscreenExit, 2000);
}

function setExpanded(mode) {
  const wasExpanded = Boolean(tankView.dataset.expanded);
  const expanded = Boolean(mode);
  if (mode) tankView.dataset.expanded = mode;
  else delete tankView.dataset.expanded;

  fullscreenExit.hidden = !expanded;
  const exitLabel = mode === 'viewport' ? '페이지 가득 보기 닫기' : '전체화면 닫기';
  fullscreenExit.setAttribute('aria-label', exitLabel);
  fullscreenExit.title = exitLabel;
  if (isEditor) menu.open = false;
  controls.inert = expanded;
  plate.inert = expanded;
  arrival.inert = expanded;
  signIn.inert = expanded;
  if (wasExpanded !== expanded) {
    if (expanded) revealFullscreenExit();
    else hideFullscreenExit();
    (expanded ? fullscreenExit : enlargedBy).focus({ preventScroll: true });
  }
  refresh();
}

tankView.addEventListener('pointermove', event => {
  if (event.pointerType !== 'touch') revealFullscreenExit();
});

// Feeding scatters a few pellets into the tank in view. The button stays pressed until they are gone.
feedButton.addEventListener('click', async () => {
  if (feedButton.getAttribute('aria-pressed') === 'true') return;
  const fed = feed();
  if (!fed) return;
  feedButton.setAttribute('aria-pressed', 'true');
  feedButton.title = '먹이 먹는 중';
  await fed;
  feedButton.setAttribute('aria-pressed', 'false');
  feedButton.title = '먹이 주기';
});

// Two ways to enlarge the tank: filling the page keeps the browser around it, while full screen takes
// over the whole screen.
let enlargedBy = fullscreenButton;

pageFillButton.addEventListener('click', () => {
  if (changingFullscreen || tankView.dataset.expanded) return;
  enlargedBy = pageFillButton;
  setExpanded('viewport');
});

fullscreenButton.addEventListener('click', async () => {
  if (changingFullscreen || tankView.dataset.expanded) return;
  enlargedBy = fullscreenButton;
  changingFullscreen = true;
  try {
    await tankView.requestFullscreen();
    setExpanded('native');
  } catch {
    // Where the browser refuses, the page is the most the tank can fill.
    setExpanded('viewport');
  } finally {
    changingFullscreen = false;
  }
});

fullscreenExit.addEventListener('click', async () => {
  if (document.fullscreenElement === tankView) await document.exitFullscreen().catch(() => {});
  if (document.fullscreenElement !== tankView) setExpanded(null);
});

document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement === tankView) setExpanded('native');
  else if (tankView.dataset.expanded === 'native') setExpanded(null);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !specimenPhotos?.dialog.open && tankView.dataset.expanded === 'viewport') {
    event.preventDefault();
    setExpanded(null);
  }
});

function showArrival() {
  if (!pendingArrival) return;
  const tank = tanks[selected];
  const record = tank.records.find(item => item.id === pendingArrival);
  const actor = tank.actors.find(item => item.id === pendingArrival);
  pendingArrival = null;
  const url = new URL(location.href);
  url.searchParams.delete('added');
  history.replaceState(null, '', url);
  if (!record || !actor) return;

  highlighted = actor.link;
  highlighted.classList.add('new-specimen');
  arrivalDetails.href = specimenPhotos.specimenHref(record, tank.key);
  arrival.hidden = false;
  arrivalMessage.textContent = specimenName(record)
    + ' · ' + tank.name + ' 수조에 등록했어요.';
}

function dismissArrival() {
  pendingArrival = null;
  highlighted?.classList.remove('new-specimen');
  highlighted = undefined;
  arrival.hidden = true;
}

document.getElementById('dismiss-arrival').addEventListener('click', () => {
  dismissArrival();
  menuToggle.focus();
});

function showTitle(value) {
  title.textContent = value || defaultTitle;
  if (isViewer) document.title = value || '아쿠아덱스 (Aquadex)';
}

function showStock(stock) {
  loading.remove();
  viewerStatus.hidden = true;
  controls.hidden = tankView.hidden = plate.hidden = false;
  signIn.hidden = !showEditorLogin;
  renderStock(stock);
  refresh();
}

function showLoadError(message) {
  specimenPhotos.sync();
  researcherProfile.close();
  renderStock(makeInitialStock());
  loading.remove();
  controls.hidden = tankView.hidden = plate.hidden = true;
  viewerStatus.textContent = message;
  viewerStatus.hidden = false;
}

async function syncViewer(revision) {
  try {
    const { title, stock, researcher } = await readViewer(viewerToken);
    if (revision !== stockRevision) return;
    specimenPhotos.sync(stock);
    showTitle(title);
    researcherProfile.show(researcher);
    showStock(stock);
  } catch (error) {
    if (revision !== stockRevision) return;
    showLoadError(error.message);
  }
}

async function syncStock() {
  const revision = ++stockRevision;
  if (isViewer) return syncViewer(revision);
  if (isExample) {
    showTitle(isPreview ? '' : '예시 수조');
    showStock(previewStock());
    return;
  }
  readAquariumSettings().then(settings => {
    if (revision !== stockRevision) return;
    showTitle(settings.title);
    researcherProfile.show(researcherFromSettings(settings));
  }).catch(() => {
    if (revision !== stockRevision) return;
    showTitle('');
    researcherProfile.show();
  });
  try {
    const stock = await readStock();
    if (revision !== stockRevision) return;
    specimenPhotos.sync(stock);
    showStock(stock);
    showArrival();
  } catch (error) {
    if (revision !== stockRevision) return;
    showLoadError(error.message);
  }
}

async function resume() {
  if (!isViewer && !isPreview) {
    const session = await readSession().catch(() => null);
    if (session && Boolean(session.authenticated) !== isEditor) {
      location.reload();
      return;
    }
  }
  syncStock();
}

const requested = initialParams.get('tank');
selectTank(Math.max(0, tanks.findIndex(tank => tank.key === requested)));
syncStock();
window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
window.addEventListener('hashchange', () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('view');
  if (token !== viewerToken) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resume();
});
