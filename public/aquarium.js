import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { makeInitialStock, readAquariumSettings, readStock, readViewer } from './specimen-storage.js?v=06eddd1ef256';
import { mountAquarium } from './aquarium-live.js?v=51d6e65c1067';
import { previewStock } from './specimen-preview.js?v=99fdcb46ce62';
import { demoResearcher, mountResearcherProfile, researcherFromSettings } from './researcher-profile.js?v=51cef6750719';

const aquarium = document.querySelector('.aquarium');
const tankView = document.getElementById('tank-view');
const title = document.getElementById('tank-owner-title');
const plate = document.getElementById('tank-plate-frame');
const viewerStatus = document.getElementById('tank-viewer-status');
const photoDialog = document.getElementById('viewer-photo-dialog');
const photoName = document.getElementById('viewer-photo-name');
const photoScientific = document.getElementById('viewer-photo-scientific');
const photoStatus = document.getElementById('viewer-photo-status');
const photoGallery = document.getElementById('viewer-photo-gallery');
const controls = document.getElementById('tank-controls');
const fullscreenButton = document.getElementById('tank-fullscreen');
const fullscreenExit = document.getElementById('tank-fullscreen-exit');
const photoAdd = document.getElementById('photo-add');
const catalogLink = document.getElementById('catalog-link');
const mineLink = document.getElementById('mine-link');
const menu = document.getElementById('tank-menu');
const menuToggle = menu.querySelector('summary');
const tankButtons = [...aquarium.querySelectorAll('.tank-selector button')];
setupSiteMenu(menu);
for (const link of [catalogLink, photoAdd, mineLink]) {
  link.addEventListener('click', () => { menu.open = false; });
}
const arrival = document.getElementById('tank-arrival');
const arrivalMessage = document.getElementById('arrival-message');
const arrivalDetails = document.getElementById('arrival-details');
const initialParams = new URLSearchParams(location.search);
const viewerToken = new URLSearchParams(location.hash.slice(1)).get('view');
const isViewer = viewerToken !== null;
const isPreview = !isViewer && initialParams.get('preview') === 'aquarium';
const researcherProfile = mountResearcherProfile(document.getElementById('tank-researcher'), { demo: isPreview });
if (!isViewer) researcherProfile.show(demoResearcher);
const defaultTitle = 'My Aquadex';
let pendingArrival = isViewer || isPreview ? null : initialParams.get('added');
let highlighted;
const { tanks, renderStock, refresh, specimenName } = mountAquarium(aquarium, {
  readOnly: isViewer || isPreview,
  showPhotos: isViewer ? showViewerPhotos : undefined,
});
if (isViewer || isPreview) {
  photoAdd.remove();
  mineLink.remove();
}
if (isViewer) {
  controls.hidden = tankView.hidden = plate.hidden = true;
  viewerStatus.textContent = '수조를 불러오는 중이에요.';
  viewerStatus.hidden = false;
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
} else {
  menu.hidden = false;
}
let selected = 0;
let stockRevision = 0;
let changingFullscreen = false;
let photoRequest;
let photoRevision;

function selectTank(index, updateLocation = false) {
  if (updateLocation && selected !== index) dismissArrival();
  selected = index;
  const tank = tanks[selected];
  if (!isViewer) {
    const catalogParams = new URLSearchParams({ from: tank.key });
    if (isPreview) catalogParams.set('preview', 'catalog');
    catalogLink.href = 'lab.html?' + catalogParams;
    if (!isPreview) {
      mineLink.href = 'mine.html?' + catalogParams;
      photoAdd.href = 'convert.html?' + new URLSearchParams({ water: tank.key, from: tank.key });
    }
  }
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
  menu.open = false;
  controls.inert = expanded;
  plate.inert = expanded;
  arrival.inert = expanded;
  if (wasExpanded !== expanded) {
    if (expanded) revealFullscreenExit();
    else hideFullscreenExit();
    (expanded ? fullscreenExit : fullscreenButton).focus({ preventScroll: true });
  }
  refresh();
}

tankView.addEventListener('pointermove', event => {
  if (event.pointerType !== 'touch') revealFullscreenExit();
});

fullscreenButton.addEventListener('click', async () => {
  if (changingFullscreen || tankView.dataset.expanded) return;
  changingFullscreen = true;
  try {
    if (document.fullscreenEnabled && tankView.requestFullscreen) {
      try {
        await tankView.requestFullscreen();
        setExpanded('native');
      } catch {
        setExpanded('viewport');
      }
    } else {
      setExpanded('viewport');
    }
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
  if (event.key === 'Escape' && !photoDialog.open && tankView.dataset.expanded === 'viewport') {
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
  arrivalDetails.href = highlighted.href;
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

function releaseViewerPhotos() {
  photoRequest?.abort();
  photoRequest = photoRevision = undefined;
  for (const image of photoGallery.children) URL.revokeObjectURL(image.src);
  photoGallery.replaceChildren();
}

photoDialog.addEventListener('close', () => {
  if (!photoDialog.open) releaseViewerPhotos();
});

async function showViewerPhotos(record) {
  if (photoDialog.open) return;
  releaseViewerPhotos();
  const name = specimenName(record);
  const scientific = record.details.scientific;
  photoName.textContent = name;
  photoScientific.textContent = scientific === name ? '' : scientific;
  photoStatus.textContent = '표본 사진을 불러오는 중이에요.';
  photoStatus.hidden = false;
  photoRevision = record.revision;
  photoDialog.showModal();

  const request = new AbortController();
  photoRequest = request;
  const photos = await Promise.allSettled(Array.from({ length: record.photoCount }, async (_, index) => {
    const response = await fetch(`/api/viewer/photos/${record.revision}/${index}`, {
      cache: 'no-store', credentials: 'omit', signal: request.signal,
      headers: { 'X-Aquadex-Viewer': viewerToken },
    });
    if (!response.ok) throw new Error('표본 사진을 불러오지 못했어요.');
    return response.blob();
  }));
  if (request.signal.aborted || !photoDialog.open) return;

  for (const [index, photo] of photos.entries()) {
    if (photo.status !== 'fulfilled') continue;
    const image = document.createElement('img');
    image.src = URL.createObjectURL(photo.value);
    image.alt = name + ' 표본 사진 ' + (index + 1);
    photoGallery.append(image);
  }
  photoStatus.hidden = photoGallery.children.length === photos.length;
  photoStatus.textContent = '일부 표본 사진을 불러오지 못했어요.';
}

async function syncViewer(revision) {
  try {
    if (!/^[0-9a-f]{32}$/.test(viewerToken)) throw new Error('공유 링크를 사용할 수 없어요.');
    const { title, stock, researcher } = await readViewer(viewerToken);
    if (revision !== stockRevision) return;
    if (photoDialog.open && !Object.values(stock).flat().some(record => record.revision === photoRevision && record.photoCount)) {
      photoDialog.close();
    }
    showTitle(title);
    researcherProfile.show(researcher);
    viewerStatus.hidden = true;
    controls.hidden = tankView.hidden = plate.hidden = false;
    renderStock(stock);
    refresh();
  } catch (error) {
    if (revision !== stockRevision) return;
    if (photoDialog.open) photoDialog.close();
    researcherProfile.close();
    showTitle('');
    renderStock(makeInitialStock());
    controls.hidden = tankView.hidden = plate.hidden = true;
    viewerStatus.textContent = error.message;
    viewerStatus.hidden = false;
  }
}

async function syncStock() {
  const revision = ++stockRevision;
  if (isViewer) return syncViewer(revision);
  if (isPreview) {
    showTitle('');
    renderStock(previewStock());
    return;
  }
  readAquariumSettings().then(settings => {
    if (revision !== stockRevision) return;
    showTitle(settings.title);
    researcherProfile.show(researcherFromSettings(settings));
  }).catch(() => {
    if (revision !== stockRevision) return;
    showTitle('');
    researcherProfile.show(demoResearcher);
  });
  try {
    const stock = await readStock();
    if (revision !== stockRevision) return;
    renderStock(stock);
    showArrival();
  } catch {
    if (revision !== stockRevision) return;
    renderStock(makeInitialStock());
    showArrival();
  }
}

const requested = initialParams.get('tank');
selectTank(Math.max(0, tanks.findIndex(tank => tank.key === requested)));
window.addEventListener('pageshow', syncStock);
window.addEventListener('hashchange', () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('view');
  if (token !== viewerToken) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncStock();
});
