import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { mountAquarium } from './aquarium-live.js?v=f09a31d24482';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';
import { makeInitialStock, readAquariumSettings, readStock } from './specimen-storage.js?v=5fa9141986ec';
import { previewStock } from './specimen-preview.js?v=99fdcb46ce62';
import { catalogPreviewStock } from './catalog-preview.js?v=068681fabca9';
import { demoResearcher, mountResearcherProfile, researcherFromSettings } from './researcher-profile.js?v=bd0abe3dd0e9';

const params = new URLSearchParams(location.search);
const isPreview = params.get('preview') === 'catalog';
const researcherProfile = mountResearcherProfile(document.getElementById('catalog-researcher'));
researcherProfile.show(demoResearcher);
const cardTemplate = document.getElementById('catalog-card');
const paginationTemplate = document.getElementById('catalog-pagination');
const catalogPageSize = 4;
const catalogList = document.querySelector('.catalog-groups');
const catalogGroups = [...catalogList.querySelectorAll('.catalog-section')].map(setupCatalogGroup);
const catalogStatus = document.getElementById('catalog-status');
const catalogExample = document.getElementById('catalog-example');
const catalogTools = document.getElementById('catalog-tools');
const catalogQuery = document.getElementById('catalog-query');
const searchStatus = document.getElementById('catalog-search-status');
const compare = document.getElementById('compare');
const overviewStatus = document.getElementById('overview-status');
const overview = mountAquarium(compare.querySelector('.tank-overview'), {
  isActive: () => compare.open,
  specimenReturn: 'overview',
  readOnly: isPreview,
});
let stock;
let stockRevision = 0;
let catalogRecords;
let catalogIsExample = false;

function specimenNames(record) {
  const reference = speciesCatalog[record.species];
  const scientific = record.details?.scientific || reference?.scientific || '';
  const name = record.details?.name || reference?.name || scientific || '등록 개체';
  return { name, scientific };
}

function searchForm(value) {
  return value.normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g, ' ').trim();
}

function specimenCard(tank, record, example) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  const { name, scientific } = specimenNames(record);
  const link = card.querySelector('a');
  const destination = new URLSearchParams({ from: tank, id: record.id, return: 'catalog' });
  if (example) destination.set('preview', 'catalog');
  link.href = 'specimen.html?' + destination;
  card.querySelector('img').src = record.sprite;
  const title = card.querySelector('h3');
  title.textContent = name;
  title.classList.toggle('scientific-only', name === scientific);
  title.title = name;
  const subtitle = card.querySelector('.scientific');
  subtitle.textContent = scientific;
  subtitle.title = scientific;
  subtitle.hidden = !scientific || scientific === name;
  return card;
}

function setupCatalogGroup(section) {
  const tank = section.dataset.water;
  const pagination = paginationTemplate.content.firstElementChild.cloneNode(true);
  pagination.setAttribute('aria-label', tankNames[tank] + ' 도감 페이지');
  section.after(pagination);
  const group = {
    tank,
    wrapper: section.parentElement,
    grid: section.querySelector('.catalog-grid'),
    empty: section.querySelector('.catalog-empty'),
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
  const cards = records.slice(start, start + catalogPageSize).map(record => specimenCard(group.tank, record, group.example));
  group.grid.replaceChildren(...cards);
  group.empty.hidden = !group.records || records.length > 0;
  group.pagination.hidden = pageCount <= 1;
  group.previous.disabled = group.page === 0;
  group.next.disabled = group.page >= pageCount - 1;
  const label = (group.page + 1) + ' / ' + pageCount;
  if (group.pageNumber.textContent !== label) group.pageNumber.textContent = label;
}

function renderCatalog(recordsByTank, example = false) {
  catalogRecords = recordsByTank;
  catalogIsExample = example;
  catalogTools.hidden = !recordsByTank;
  catalogExample.hidden = !example;
  const term = searchForm(catalogQuery.value);
  catalogList.classList.toggle('is-filtered', Boolean(term));
  let matches = 0;
  for (const group of catalogGroups) {
    if (group.example !== example) group.page = 0;
    group.example = example;
    const records = recordsByTank?.[group.tank]?.filter(record => {
      if (!term) return true;
      const { name, scientific } = specimenNames(record);
      return searchForm(name + ' ' + scientific).includes(term);
    });
    if (!example) records?.reverse();
    group.records = records;
    group.wrapper.hidden = Boolean(term && !records?.length);
    matches += records?.length ?? 0;
    renderCatalogPage(group);
  }
  const searching = Boolean(term && recordsByTank);
  const resultText = matches > 0 ? '검색 결과 ' + matches + '마리' : '검색어와 일치하는 개체가 없어요.';
  searchStatus.classList.toggle('visually-hidden', !searching || matches > 0);
  searchStatus.textContent = searching ? resultText : '';
}

catalogQuery.addEventListener('input', () => {
  for (const group of catalogGroups) group.page = 0;
  renderCatalog(catalogRecords, catalogIsExample);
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
    renderCatalog(catalogPreviewStock(), true);
    renderOverview();
    catalogStatus.hidden = true;
    return;
  }
  readAquariumSettings().then(settings => {
    if (revision === stockRevision) researcherProfile.show(researcherFromSettings(settings));
  }).catch(() => {
    if (revision === stockRevision) researcherProfile.show(demoResearcher);
  });
  try {
    const result = await readStock();
    if (revision !== stockRevision) return;
    stock = result;
    renderCatalog(stock);
    renderOverview();
    catalogStatus.hidden = true;
  } catch (error) {
    if (revision !== stockRevision) return;
    stock = undefined;
    renderCatalog();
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
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncCatalog();
});

const previousTank = params.get('from');
const mineParams = new URLSearchParams({ back: 'lab' });
if (Object.hasOwn(tankNames, previousTank)) {
  const back = document.getElementById('catalog-back');
  const destination = new URLSearchParams({ tank: previousTank });
  if (isPreview) destination.set('preview', 'aquarium');
  back.href = './?' + destination;
  back.setAttribute('aria-label', tankNames[previousTank] + ' 수조로 돌아가기');
  mineParams.set('from', previousTank);
  document.getElementById('catalog-add').href = 'convert.html?' + new URLSearchParams({ from: 'lab', tank: previousTank });
} else if (isPreview) {
  document.getElementById('catalog-back').href = './?preview=aquarium';
}
const mineLink = document.getElementById('catalog-mine');
if (isPreview) {
  mineLink.remove();
  document.getElementById('catalog-add').hidden = true;
} else {
  mineLink.href = 'mine.html?' + mineParams;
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
