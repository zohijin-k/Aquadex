import { mountAquarium, swims } from './aquarium-live.js?v=e14e602ddb21';
import { chooseLook, drawsInSoftware } from './tank-look.js?v=27bada53bb6e';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=8fa279daabf8';
import { keepCatalogPlace, takeCatalogPlace } from './catalog-place.js?v=0e0527436a1d';
import { mountConnectionNotice, settledSession } from './connection.js?v=9688e9f1d2bb';
import { makeInitialStock, readSession, readStock, readViewer } from './specimen-storage.js?v=b285ff2bb701';
import { previewSpecimenHref, previewStock } from './specimen-preview.js?v=f36e95130db3';
import { viewerSpecimenHref } from './viewer-photos.js?v=9b93ffd9dbc7';

const params = new URLSearchParams(location.search);
const viewerToken = new URLSearchParams(location.hash.slice(1)).get('view');
const isViewer = viewerToken !== null;
const requestedPreview = !isViewer && params.get('preview') === 'catalog';
const cardTemplate = document.getElementById('catalog-card');
const catalogPageSize = 4;
// Grey cards fill the catalog from the start, before even the session has been asked for.
for (const grid of document.querySelectorAll('.catalog-grid')) {
  grid.replaceChildren(...Array.from({ length: catalogPageSize }, loadingCard));
}
const connectionNotice = mountConnectionNotice();
function showCatalogFrame(shown) {
  for (const id of ['catalog-groups', 'compare', 'catalog-status']) document.getElementById(id).hidden = !shown;
}
const editorSession = isViewer || requestedPreview ? null
  : await settledSession(connectionNotice, () => showCatalogFrame(false));
showCatalogFrame(true);
const isEditor = editorSession?.authenticated === true;
const isPreview = !isViewer && !isEditor;
const viewerHash = isViewer ? '#' + new URLSearchParams({ view: viewerToken }) : '';
if (isViewer) {
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
}
const paginationTemplate = document.getElementById('catalog-pagination');
const catalogGroups = [...document.querySelectorAll('.catalog-groups .catalog-section')].map(setupCatalogGroup);
const catalogStatus = document.getElementById('catalog-status');
const catalogTools = document.getElementById('catalog-tools');
const catalogQuery = document.getElementById('catalog-query');
const catalogClear = document.getElementById('catalog-clear');
const searchStatus = document.getElementById('catalog-search-status');
const catalogGroupList = document.getElementById('catalog-groups');
const emptyStock = document.getElementById('catalog-stock-empty');
const emptyMessage = isViewer ? '공유된 개체가 없어요.' : isPreview ? '예시 개체가 없어요.' : '등록한 개체가 없어요.';
const waterFilter = document.getElementById('catalog-water-filter');
const filterButtons = [...waterFilter.querySelectorAll('button')];
// The habitats are chosen between only where they stand below one another; see viewer.css.
const narrow = matchMedia('(max-width: 650px)');
const compare = document.getElementById('compare');
compare.open = location.hash === '#compare';
const overviewStatus = document.getElementById('overview-status');
const overviewScene = compare.querySelector('.tank-overview');
let overviewInView = false;
// The three tanks side by side are drawn in 3D where that can be done, and flat anywhere else.
let overviewLook = chooseLook(params.get('look'));
let overviewStock;
let deepTanks;
const overview = mountAquarium(overviewScene, {
  isActive: () => overviewLook === 'pixel' && compare.open && overviewInView,
  specimenReturn: 'overview',
  readOnly: isViewer || isPreview,
  specimenHref: isPreview ? (record, tank) => previewSpecimenHref(record, tank, 'overview')
    : isViewer ? catalogSpecimenHref : undefined,
});
overviewScene.classList.toggle('overview-deep', overviewLook === 'deep');
new IntersectionObserver(([entry]) => {
  overviewInView = entry.isIntersecting;
  overview.refresh();
  openDeepOverview();
}).observe(overviewScene);
compare.addEventListener('toggle', () => {
  overview.refresh();
  openDeepOverview();
});

// Nothing of the 3D tanks is loaded before they are first looked at, and each draws only while in view.
async function openDeepOverview() {
  if (overviewLook !== 'deep' || deepTanks || !compare.open || !overviewInView || !overviewStock) return;
  deepTanks = [];
  try {
    const { mountDeepTank } = await import('./tank3d.js?v=197058121509');
    for (const { key, scene } of overview.tanks) {
      const tank = mountDeepTank(scene, {
        names: tankNames,
        small: true,
        modest: drawsInSoftware(),
        specimenName: overview.specimenName,
        specimenScientific: overview.specimenScientific,
        swims,
        specimenHref: overviewSpecimenHref,
      });
      deepTanks.push(tank);
      tank.root.addEventListener('deeptanklost', () => flattenOverview());
      new IntersectionObserver(([entry]) => tank.pause(!entry.isIntersecting)).observe(scene);
      tank.setStock(overviewStock);
      await tank.show(key);
    }
  } catch (error) {
    flattenOverview(error);
  }
}

function flattenOverview(error) {
  if (error) console.warn('The 3D tanks could not be shown.', error);
  overviewLook = 'pixel';
  for (const tank of deepTanks) {
    tank.hide();
    tank.root.remove();
  }
  overviewScene.classList.remove('overview-deep');
  overview.refresh();
}

function overviewSpecimenHref(record, tank) {
  if (isPreview) return previewSpecimenHref(record, tank, 'overview');
  if (isViewer) return catalogSpecimenHref(record, tank);
  return 'specimen.html?' + new URLSearchParams({ from: tank, id: record.id, return: 'overview' });
}

let stockRevision = 0;
let catalogRecords;
let catalogIsExample = false;
const placeScope = isViewer ? 'viewer:' + viewerToken : isEditor ? 'account:' + editorSession.accountKey : 'example';
let returnPlace = takeCatalogPlace(placeScope);

function selectWaterFilter(water) {
  catalogGroupList.dataset.filter = water;
  emptyStock.hidden = water !== 'all' || catalogRecords?.length !== 0 || Boolean(catalogQuery.value.trim());
  for (const button of filterButtons) button.setAttribute('aria-pressed', String(button.dataset.filter === water));
}

emptyStock.textContent = emptyMessage;
waterFilter.hidden = false;
for (const button of filterButtons) {
  button.addEventListener('click', () => {
    selectWaterFilter(button.dataset.filter);
    renderCatalog();
  });
}
narrow.addEventListener('change', () => renderCatalog());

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

function catalogSpecimenHref(record, tank) {
  if (isViewer) return viewerSpecimenHref(viewerToken, tank, record.revision);
  if (catalogIsExample) return previewSpecimenHref(record, tank, 'catalog');
  const destination = new URLSearchParams({ from: tank, id: record.id, return: 'catalog' });
  return 'specimen.html?' + destination;
}

// A specimen as its page's address names it.
function placeId(record) {
  return isViewer ? record.revision : record.id;
}

function specimenCard({ tank, record, commonName, scientific }, highlight) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  const name = commonName || scientific || '등록 개체';
  const link = card.querySelector('a');
  link.href = catalogSpecimenHref(record, tank);
  link.dataset.specimen = placeId(record);
  const image = card.querySelector('img');
  image.src = record.sprite;
  image.toggleAttribute('data-sprite-photo', ['photo', 'outline', 'illustration'].includes(record.spriteMode));
  const title = card.querySelector('h3');
  if (commonName && highlight) appendHighlightedName(title, name, highlight);
  else title.textContent = name;
  title.title = name;
  title.classList.toggle('scientific-title', name === scientific);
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

// A card's outline in grey, standing where a specimen will be until the catalog has come in.
function loadingCard() {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  card.classList.add('catalog-loading-card');
  card.setAttribute('aria-hidden', 'true');
  card.querySelector('img').remove();
  card.querySelector('.sprite-preview').classList.add('skeleton');
  for (const line of card.querySelectorAll('h3, .scientific')) line.classList.add('skeleton', 'skeleton-line');
  return card;
}

function renderCatalogPage(group) {
  const records = group.records ?? [];
  const pageCount = Math.ceil(records.length / catalogPageSize);
  group.page = Math.max(0, Math.min(group.page, pageCount - 1));
  const start = group.page * catalogPageSize;
  const cards = records.slice(start, start + catalogPageSize).map(record => specimenCard(record, group.highlight));
  if (cards.length) {
    // Keep every row of the page in place when the last page has fewer specimens.
    while (cards.length < catalogPageSize) {
      const placeholder = cardTemplate.content.firstElementChild.cloneNode(true);
      placeholder.classList.add('catalog-placeholder');
      placeholder.setAttribute('aria-hidden', 'true');
      cards.push(placeholder);
    }
  }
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
  const water = narrow.matches ? catalogGroupList.dataset.filter : 'all';
  const shown = water === 'all' ? matches : recordsByTank[water] ?? [];
  catalogTools.hidden = !catalogRecords;
  catalogClear.hidden = !catalogQuery.value;

  for (const group of catalogGroups) {
    group.records = matches ? recordsByTank[group.tank] ?? [] : undefined;
    group.highlight = highlight;
    group.count.textContent = group.records ? group.records.length + '건' : '';
    group.section.classList.toggle('catalog-no-results', searching && group.records.length === 0);
    if (searching && water === group.tank) offerOtherWaters(group, recordsByTank);
    else group.empty.textContent = searching ? '결과 없음' : emptyMessage;
    renderCatalogPage(group);
  }
  selectWaterFilter(catalogGroupList.dataset.filter);
  searchStatus.hidden = !searching && !catalogIsExample;
  searchStatus.textContent = searching ? "'" + query + "' 검색 결과 " + shown.length + '건' : '예시 표본';
}

// The habitat chosen holds nothing of the search: say where the search does find something.
function offerOtherWaters(group, recordsByTank) {
  const buttons = Object.keys(tankNames).filter(tank => tank !== group.tank && recordsByTank[tank]).map(tank => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pixel-outline';
    button.textContent = tankNames[tank] + '에서 ' + recordsByTank[tank].length + '건 보기';
    button.addEventListener('click', () => {
      selectWaterFilter(tank);
      renderCatalog();
      filterButtons.find(filter => filter.dataset.filter === tank).focus({ preventScroll: true });
    });
    return button;
  });
  const message = document.createElement('span');
  message.textContent = tankNames[group.tank] + '에서 찾은 표본이 없어요.';
  group.empty.replaceChildren(message, ...buttons);
}

catalogGroupList.addEventListener('click', event => {
  const link = event.target.closest('.catalog-specimen[href]');
  if (!link) return;
  keepCatalogPlace({
    scope: placeScope,
    specimen: link.dataset.specimen,
    query: catalogQuery.value,
    filter: catalogGroupList.dataset.filter,
    pages: Object.fromEntries(catalogGroups.map(group => [group.tank, group.page])),
  });
});

function restorePlace({ specimen, query, filter, pages }) {
  catalogQuery.value = query;
  catalogGroupList.dataset.filter = filter;
  for (const group of catalogGroups) group.page = pages[group.tank] ?? 0;
  renderCatalog();
  // The specimen may have moved to another page meanwhile, or be gone.
  for (const group of catalogGroups) {
    const index = group.records.findIndex(({ record }) => placeId(record) === specimen);
    if (index < 0) continue;
    group.page = Math.floor(index / catalogPageSize);
    renderCatalogPage(group);
    if (!compare.open) group.grid.children[index % catalogPageSize].querySelector('a').focus();
  }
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

function renderOverview(stock) {
  compare.hidden = catalogGroupList.hidden = false;
  overview.renderStock(stock);
  overviewStock = stock;
  for (const tank of deepTanks ?? []) tank.setStock(stock);
  openDeepOverview();
  for (const tank of overview.tanks) {
    tank.scene.querySelector('.overview-empty').hidden = tank.records.length > 0;
  }
  overviewStatus.hidden = true;
}

function settleReturn() {
  if (returnPlace) restorePlace(returnPlace);
  returnPlace = null;
}

async function syncCatalog() {
  const revision = ++stockRevision;
  if (isPreview) {
    const stock = previewStock();
    showCatalog(stock, true);
    settleReturn();
    renderOverview(stock);
    catalogStatus.hidden = true;
    return;
  }
  try {
    const shared = isViewer ? await readViewer(viewerToken) : null;
    const stock = shared ? shared.stock : await readStock();
    if (revision !== stockRevision) return;
    showCatalog(stock);
    settleReturn();
    renderOverview(stock);
    catalogStatus.hidden = true;
    connectionNotice.hide();
  } catch (error) {
    if (revision !== stockRevision) return;
    if (error.temporary) {
      // The specimens already here stay; only the news of them is missing.
      if (!catalogRecords) showCatalogFrame(false);
      connectionNotice.show(catalogRecords ? '최신 표본을 불러오지 못했어요. 앞서 불러온 표본이에요.' : '표본을 불러오지 못했어요.', resume);
      return;
    }
    connectionNotice.hide();
    showCatalog();
    compare.hidden = true;
    overview.renderStock(makeInitialStock());
    catalogStatus.textContent = error.message;
    catalogStatus.classList.remove('visually-hidden');
    catalogStatus.hidden = false;
  }
}

async function resume() {
  if (!isViewer && !requestedPreview) {
    const session = await readSession().catch(() => null);
    if (session && (Boolean(session.authenticated) !== isEditor || session.accountKey !== editorSession?.accountKey)) {
      location.reload();
      return;
    }
  }
  syncCatalog();
}

syncCatalog();
window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
window.addEventListener('hashchange', () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('view');
  if (token !== viewerToken) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resume();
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
