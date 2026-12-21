import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { makeInitialStock, readAquariumSettings, readSession, readStock, readViewer } from './specimen-storage.js?v=50cf1932deb6';
import { mountAquarium, swims } from './aquarium-live.js?v=e14e602ddb21';
import { previewStock } from './specimen-preview.js?v=f36e95130db3';
import { demoResearcher, mountResearcherProfile, researcherFromSettings } from './researcher-profile.js?v=966098268f97';
import { chooseLook, drawsInSoftware } from './tank-look.js?v=27bada53bb6e';
import { tankNames } from './specimen-catalog.js?v=8fa279daabf8';
import { mountConnectionNotice, settledSession } from './connection.js?v=ff12af9a522d';
import { hourAt, hours, lightBy, momentOf } from './tank3d-night.js?v=d30a62313039';
import { mountSpecimenPhotos } from './viewer-photos.js?v=9b93ffd9dbc7';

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
const timeOpen = document.getElementById('tank-time-open');
const timeBar = document.getElementById('tank-time');
const timeText = document.getElementById('tank-time-text');
const timeRange = document.getElementById('tank-time-range');
const timeNow = document.getElementById('tank-time-now');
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
const connectionNotice = mountConnectionNotice();
const editorSession = isViewer || isPreview ? null : await settledSession(connectionNotice, () => {
  loading.hidden = viewerStatus.hidden = true;
});
loading.hidden = viewerStatus.hidden = false;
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
// The tank is in three dimensions. The flat pixel one stands in only where that cannot be drawn.
let deep = null;
let look = chooseLook(initialParams.get('look'));
let latestStock = null;
const { tanks, renderStock, refresh, specimenName, specimenScientific, feed } = mountAquarium(aquarium, {
  isActive: () => look === 'pixel',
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
  if (look === 'deep') deep?.show(tank.key).catch(abandonDeepTank);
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
  const fed = look === 'deep' ? deep?.feed() : feed();
  if (!fed) return;
  feedButton.setAttribute('aria-pressed', 'true');
  feedButton.title = '먹이 먹는 중';
  await fed;
  feedButton.setAttribute('aria-pressed', 'false');
  feedButton.title = '먹이 주기';
});

// The 3D tank has the light of the time of day where its watcher is. Along the slider it can be any other, for
// this visit only: whoever opens the page, or comes back to it after a while, finds it as the clock says.
// An address with ?time=day, dusk, night or dawn starts it there whatever the clock says.
const askedHour = Object.hasOwn(hours, initialParams.get('time') ?? '') ? hours[initialParams.get('time')] : undefined;
const momentNames = { dawn: '새벽', day: '낮', dusk: '해 질 녘', night: '밤' };
const visitGap = 10 * 60_000;
let chosenHour = askedHour;
let leftAt = 0;
const hourNow = () => chosenHour ?? hourAt(new Date());

function showTime(byHand = false) {
  const hour = hourNow();
  const minutes = Math.round(hour * 60);
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  timeOpen.dataset.shown = momentOf(hour);
  timeText.textContent = h + ':' + String(m).padStart(2, '0');
  if (!byHand) timeRange.value = minutes;
  timeRange.setAttribute('aria-valuetext', `${h}시${m ? ` ${m}분` : ''}, ${momentNames[momentOf(hour)]}`);
  timeNow.setAttribute('aria-disabled', String(chosenHour === undefined));
  deep?.setTime(lightBy(hour), byHand);
}

function openTime(open) {
  timeBar.hidden = !open;
  timeOpen.setAttribute('aria-expanded', String(open));
}

timeOpen.addEventListener('click', () => openTime(timeBar.hidden));
// A press anywhere else puts the slider away, and leaves the tank at the time it was moved to.
document.addEventListener('pointerdown', event => {
  if (!timeBar.hidden && !timeBar.contains(event.target) && !timeOpen.contains(event.target)) openTime(false);
});

timeRange.addEventListener('input', () => {
  chosenHour = timeRange.valueAsNumber / 60;
  showTime(true);
});
timeNow.addEventListener('click', () => {
  chosenHour = undefined;
  showTime();
});
// The browser may also bring the page back as it was left, with no loading of it.
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  chosenHour = askedHour;
  showTime();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    leftAt = Date.now();
    return;
  }
  if (Date.now() - leftAt >= visitGap) chosenHour = askedHour;
  showTime();
});
showTime();
// What was chosen stays as it is; only the clock goes on.
setInterval(() => { if (chosenHour === undefined) showTime(); }, 60_000);

function applyLook() {
  const isDeep = look === 'deep';
  document.body.classList.toggle('tank-deep', isDeep);
  // The tank's name stands beside the choice of water, or under the frame of the flat tank.
  if (isDeep) controls.querySelector('.tank-selector').after(plate);
  else tankView.after(plate);
}

async function mountDeep() {
  if (!deep) {
    const { mountDeepTank } = await import('./tank3d.js?v=d92348827f1a');
    if (look !== 'deep') return;
    deep ??= mountDeepTank(tankView, {
      names: tankNames,
      modest: drawsInSoftware(),
      time: lightBy(hourNow()),
      specimenName,
      specimenScientific,
      swims,
      photos: specimenPhotos,
      specimenHref: specimenPhotos.specimenHref,
    });
    deep.root.addEventListener('deeptanklost', () => abandonDeepTank());
  }
  return deep;
}

async function openDeepTank() {
  if (!await mountDeep()) return;
  if (latestStock) deep.setStock(latestStock);
  await deep.show(tanks[selected].key);
}

// Whatever goes wrong with the deep tank, the flat one still shows every specimen.
function abandonDeepTank(error) {
  if (error) console.warn('The 3D tank could not be shown.', error);
  if (look !== 'deep') return;
  look = 'pixel';
  deep?.hide();
  applyLook();
  refresh();
}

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
  if (event.key !== 'Escape' || specimenPhotos?.dialog.open) return;
  if (!timeBar.hidden) {
    event.preventDefault();
    openTime(false);
    timeOpen.focus();
  } else if (look === 'deep' && deep?.chosen) {
    event.preventDefault();
    deep.release();
  } else if (look === 'deep' && deep?.away) {
    event.preventDefault();
    deep.comeBack();
  } else if (tankView.dataset.expanded === 'viewport') {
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
  if (look === 'deep') deep?.show(tank.key).then(() => deep.find(record.id)).catch(abandonDeepTank);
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
  connectionNotice.hide();
  controls.hidden = tankView.hidden = plate.hidden = false;
  signIn.hidden = !showEditorLogin;
  renderStock(stock);
  latestStock = stock;
  if (look === 'deep') openDeepTank().catch(abandonDeepTank);
  refresh();
}

function showLoadError({ message, temporary }) {
  if (temporary) {
    // What is already in the tank stays there; only the news of it is missing.
    if (!latestStock) loading.hidden = viewerStatus.hidden = true;
    connectionNotice.show(latestStock ? '최신 수조를 불러오지 못했어요. 앞서 불러온 모습이에요.' : '수조를 불러오지 못했어요.', resume);
    return;
  }
  connectionNotice.hide();
  latestStock = null;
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
    showLoadError(error);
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
  }).catch(error => {
    if (revision !== stockRevision || (error.temporary && latestStock)) return;
    showTitle('');
    researcherProfile.show();
  });
  try {
    const stock = await readStock();
    if (revision !== stockRevision) return;
    specimenPhotos.sync(stock);
    showStock(stock);
    showArrival();
    lightenStock(stock);
  } catch (error) {
    if (revision !== stockRevision) return;
    showLoadError(error);
  }
}

// The editor's pictures that were saved as heavy PNG are saved again as WebP, once the tank has had time
// to come up: see sprite-upkeep.js. The tank is then read again, for the revisions that changed with them.
let lightening = false;
function lightenStock(stock) {
  const heavy = Object.values(stock).flat().filter(({ sprite }) => sprite.startsWith('data:image/png;base64,') && sprite.length >= 64 * 1024);
  if (lightening || !heavy.length) return;
  lightening = true;
  setTimeout(async () => {
    try {
      const { lightenSprites } = await import('./sprite-upkeep.js?v=0dffea99d325');
      if (await lightenSprites(heavy)) syncStock();
    } catch {
      // They stay as they are until the next visit.
    }
  }, 2500);
}

async function resume() {
  if (!isViewer && !isPreview) {
    const session = await readSession().catch(() => null);
    if (session && (Boolean(session.authenticated) !== isEditor || session.accountKey !== editorSession?.accountKey)) {
      location.reload();
      return;
    }
  }
  syncStock();
}

applyLook();
const requested = initialParams.get('tank');
selectTank(Math.max(0, tanks.findIndex(tank => tank.key === requested)));
syncStock();
// The specimens take a while to arrive, time enough to load the 3D tank and build its scenery. Should that
// fail, it is tried again, and answered for, once they are here.
if (look === 'deep') mountDeep().then(tank => (latestStock ? null : tank?.prepare(tanks[selected].key))).catch(() => {});
window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
window.addEventListener('hashchange', () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('view');
  if (token !== viewerToken) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  showTime();
  resume();
});
