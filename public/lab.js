import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { mountAquarium } from './aquarium-live.js?v=f09a31d24482';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';
import { makeInitialStock, readAquariumSettings, readStock, readViewer } from './specimen-storage.js?v=d9b16285ad50';
import { previewStock } from './specimen-preview.js?v=99fdcb46ce62';
import { catalogPreviewStock } from './catalog-preview.js?v=068681fabca9';
import { demoResearcher, mountResearcherProfile, researcherFromSettings } from './researcher-profile.js?v=51cef6750719';
import { mountViewerPhotos } from './viewer-photos.js?v=8021caa2ae26';

const params = new URLSearchParams(location.search);
const viewerToken = new URLSearchParams(location.hash.slice(1)).get('view');
const isViewer = viewerToken !== null;
const isPreview = !isViewer && params.get('preview') === 'catalog';
const viewerHash = isViewer ? '#' + new URLSearchParams({ view: viewerToken }) : '';
const viewerPhotos = isViewer ? mountViewerPhotos(viewerToken) : null;
const researcherButton = document.getElementById('catalog-researcher');
const researcherProfile = mountResearcherProfile(researcherButton, { demo: isPreview });
if (isViewer) {
  researcherButton.hidden = true;
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
} else {
  researcherProfile.show(demoResearcher);
}
const cardTemplate = document.getElementById('catalog-card');
const paginationTemplate = document.getElementById('catalog-pagination');
const catalogPageSize = 4;
const catalogGroups = [...document.querySelectorAll('.catalog-groups .catalog-section')].map(setupCatalogGroup);
const catalogStatus = document.getElementById('catalog-status');
const catalogTools = document.getElementById('catalog-tools');
const catalogQuery = document.getElementById('catalog-query');
const catalogClear = document.getElementById('catalog-clear');
const searchStatus = document.getElementById('catalog-search-status');
const compare = document.getElementById('compare');
const overviewStatus = document.getElementById('overview-status');
const overview = mountAquarium(compare.querySelector('.tank-overview'), {
  isActive: () => compare.open,
  specimenReturn: 'overview',
  readOnly: isViewer || isPreview,
  showPhotos: viewerPhotos?.show,
});
let stock;
let stockRevision = 0;
let catalogRecords;
let catalogIsExample = false;

function searchText(value) {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function appendHighlightedName(title, name, highlight) {
  let end = 0;
  for (const match of name.matchAll(highlight)) {
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    title.append(name.slice(end, match.index), mark);
    end = match.index + match[0].length;
  }
  title.append(name.slice(end));
}

function specimenCard({ tank, record, commonName, scientific }, highlight) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  const link = card.querySelector('a');
  const name = commonName || scientific || '등록 개체';
  if (isViewer) {
    if (record.photoCount) {
      const photoButton = document.createElement('button');
      photoButton.type = 'button';
      photoButton.className = 'catalog-photo-trigger';
      photoButton.title = name + ' 사진 보기';
      photoButton.setAttribute('aria-label', photoButton.title);
      photoButton.setAttribute('aria-haspopup', 'dialog');
      photoButton.addEventListener('click', () => viewerPhotos.show(record));
      card.classList.add('catalog-photo-card');
      card.append(photoButton);
    }
  } else {
    const destination = new URLSearchParams({ from: tank, id: record.id, return: 'catalog' });
    if (catalogIsExample) destination.set('preview', 'catalog');
    link.href = 'specimen.html?' + destination;
  }
  card.querySelector('img').src = record.sprite;
  const title = card.querySelector('h3');
  if (commonName && highlight) appendHighlightedName(title, name, highlight);
  else title.textContent = name;
  title.title = name;
  const subtitle = card.querySelector('.scientific');
  subtitle.textContent = scientific;
  subtitle.title = scientific;
  subtitle.hidden = !scientific || scientific === name;
  return card;
}

function setupCatalogGroup(section) {
  const tank = section.dataset.water;
  const slot = paginationTemplate.content.firstElementChild.cloneNode(true);
  const pagination = slot.querySelector('.catalog-pagination');
  pagination.setAttribute('aria-label', tankNames[tank] + ' 도감 페이지');
  section.append(slot);
  const group = {
    tank,
    section,
    grid: section.querySelector('.catalog-grid'),
    empty: section.querySelector('.catalog-empty'),
    count: section.querySelector('.catalog-count'),
    pagination,
    pageNumber: pagination.querySelector('.catalog-page-number'),
    previous: pagination.querySelector('[data-page-step="-1"]'),
    next: pagination.querySelector('[data-page-step="1"]'),
    page: 0,
    records: undefined,
  };
  for (const button of [group.previous, group.next]) {
    button.addEventListener('click', () => {
      group.page += Number(button.dataset.pageStep);
      renderCatalogPage(group);
      if (button.disabled) (button === group.previous ? group.next : group.previous).focus({ preventScroll: true });
    });
  }
  return group;
}

function renderCatalogPage(group) {
  const records = group.records ?? [];
  const pageCount = Math.ceil(records.length / catalogPageSize);
  group.page = Math.max(0, Math.min(group.page, pageCount - 1));
  const start = group.page * catalogPageSize;
  const cards = records.slice(start, start + catalogPageSize).map(record => specimenCard(record, group.highlight));
  group.grid.replaceChildren(...cards);
  group.empty.hidden = !group.records || records.length > 0;
  group.pagination.hidden = pageCount <= 1;
  group.previous.disabled = group.page === 0;
  group.next.disabled = group.page >= pageCount - 1;
  const label = pageCount ? (group.page + 1) + ' / ' + pageCount : '';
  if (group.pageNumber.textContent !== label) group.pageNumber.textContent = label;
}

function renderCatalog() {
  const query = catalogQuery.value.trim();
  const term = searchText(query);
  const pattern = term.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const matcher = term ? new RegExp(pattern, 'iu') : null;
  const highlight = matcher ? new RegExp(pattern, 'giu') : null;
  const matches = matcher
    ? catalogRecords?.filter(({ commonName, scientific }) => matcher.test(commonName) || matcher.test(scientific))
    : catalogRecords;
  const recordsByTank = Object.groupBy(matches ?? [], record => record.tank);
  const searching = Boolean(matcher && matches);
  catalogTools.hidden = !catalogRecords;
  catalogClear.hidden = !catalogQuery.value;

  for (const group of catalogGroups) {
    group.records = matches ? recordsByTank[group.tank] ?? [] : undefined;
    group.highlight = highlight;
    group.count.textContent = group.records ? group.records.length + '건' : '';
    group.section.classList.toggle('catalog-no-results', searching && group.records.length === 0);
    group.empty.textContent = searching ? '결과 없음' : isViewer ? '공유된 개체가 없어요.' : '등록한 개체가 없어요.';
    renderCatalogPage(group);
  }
  searchStatus.hidden = !searching && !catalogIsExample;
  searchStatus.textContent = searching ? "'" + query + "' 검색 결과 " + matches.length + '건' : '예시 표본';
}

function showCatalog(recordsByTank, example = false) {
  if (catalogIsExample !== example) {
    for (const group of catalogGroups) group.page = 0;
  }
  catalogIsExample = example;
  catalogRecords = recordsByTank && Object.entries(recordsByTank).flatMap(([tank, records]) => {
    const ordered = example ? records : [...records].reverse();
    return ordered.map(record => {
      const reference = speciesCatalog[record.species];
      const commonName = searchText(record.details?.name ?? reference?.name ?? '');
      const scientific = searchText(record.details?.scientific || reference?.scientific || '');
      return { tank, record, commonName, scientific };
    });
  });
  renderCatalog();
}

function resetCatalogSearch() {
  for (const group of catalogGroups) group.page = 0;
  renderCatalog();
}

catalogQuery.addEventListener('input', resetCatalogSearch);
catalogClear.addEventListener('click', () => {
  catalogQuery.value = '';
  catalogQuery.focus();
  resetCatalogSearch();
});

function renderOverview() {
  if (!stock || !compare.open) return;
  overview.renderStock(stock);
  for (const tank of overview.tanks) {
    tank.scene.querySelector('.overview-empty').hidden = tank.records.length > 0;
  }
  overviewStatus.hidden = true;
}

async function syncCatalog() {
  const revision = ++stockRevision;
  if (isPreview) {
    stock = previewStock();
    showCatalog(catalogPreviewStock(), true);
    renderOverview();
    catalogStatus.hidden = true;
    return;
  }
  if (!isViewer) {
    readAquariumSettings().then(settings => {
      if (revision === stockRevision) researcherProfile.show(researcherFromSettings(settings));
    }).catch(() => {
      if (revision === stockRevision) researcherProfile.show(demoResearcher);
    });
  }
  try {
    const shared = isViewer ? await readViewer(viewerToken) : null;
    const result = shared ? shared.stock : await readStock();
    if (revision !== stockRevision) return;
    stock = result;
    if (shared) {
      viewerPhotos.sync(stock);
      researcherProfile.show(shared.researcher);
      researcherButton.hidden = false;
    }
    showCatalog(stock);
    renderOverview();
    catalogStatus.hidden = true;
  } catch (error) {
    if (revision !== stockRevision) return;
    if (isViewer) {
      viewerPhotos.sync();
      researcherProfile.close();
      researcherButton.hidden = true;
    }
    stock = undefined;
    showCatalog();
    overview.renderStock(makeInitialStock());
    for (const tank of overview.tanks) tank.scene.querySelector('.overview-empty').hidden = true;
    for (const status of [catalogStatus, overviewStatus]) {
      status.textContent = error.message;
      status.hidden = false;
    }
  }
}

compare.addEventListener('toggle', () => {
  overview.refresh();
  renderOverview();
});
window.addEventListener('pageshow', syncCatalog);
window.addEventListener('hashchange', () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('view');
  if (token !== viewerToken) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncCatalog();
});

const previousTank = params.get('from');
const back = document.getElementById('catalog-back');
const backParams = new URLSearchParams();
const addLink = document.getElementById('catalog-add');
if (Object.hasOwn(tankNames, previousTank)) {
  backParams.set('tank', previousTank);
  back.setAttribute('aria-label', tankNames[previousTank] + ' 수조로 돌아가기');
}
if (isPreview) backParams.set('preview', 'aquarium');
back.href = './' + (backParams.size ? '?' + backParams : '') + viewerHash;
const mineLink = document.getElementById('catalog-mine');
if (isViewer || isPreview) {
  addLink.remove();
  mineLink.remove();
} else {
  const mineParams = new URLSearchParams({ back: 'lab' });
  if (Object.hasOwn(tankNames, previousTank)) {
    mineParams.set('from', previousTank);
    addLink.href = 'convert.html?' + new URLSearchParams({ from: 'lab', tank: previousTank });
  }
  mineLink.href = 'mine.html?' + mineParams;
  mineLink.hidden = addLink.hidden = false;
}
const menu = document.getElementById('catalog-menu');
setupSiteMenu(menu);

for (const button of document.querySelectorAll('.catalog-jump')) {
  const target = document.getElementById(button.getAttribute('aria-controls'));
  if (location.hash === '#' + target.id) target.open = true;
  button.setAttribute('aria-expanded', String(target.open));
  target.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(target.open)));
  button.addEventListener('click', () => {
    menu.open = false;
    target.open = true;
    const summary = target.querySelector('summary');
    summary.focus({ preventScroll: true });
    summary.scrollIntoView({ block: 'start' });
  });
}
