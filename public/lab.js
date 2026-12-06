import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { mountAquarium } from './aquarium-live.js?v=f09a31d24482';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';
import { makeInitialStock, readStock } from './specimen-storage.js?v=5fa9141986ec';

const cardTemplate = document.getElementById('catalog-card');
const paginationTemplate = document.getElementById('catalog-pagination');
const catalogPageSize = 4;
const catalogGroups = [...document.querySelectorAll('.catalog-groups .catalog-section')].map(setupCatalogGroup);
const catalogStatus = document.getElementById('catalog-status');
const compare = document.getElementById('compare');
const overviewStatus = document.getElementById('overview-status');
const overview = mountAquarium(compare.querySelector('.tank-overview'), {
  isActive: () => compare.open,
  specimenReturn: 'overview',
});
let stock;
let stockRevision = 0;

function specimenCard(tank, record) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  const reference = speciesCatalog[record.species];
  const scientific = record.details?.scientific || reference?.scientific || '';
  const name = record.details?.name || reference?.name || scientific || '등록 개체';
  const link = card.querySelector('a');
  link.href = 'specimen.html?' + new URLSearchParams({ from: tank, id: record.id });
  card.querySelector('img').src = record.sprite;
  const title = card.querySelector('h3');
  title.textContent = name;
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
  const cards = records.slice(start, start + catalogPageSize).map(record => specimenCard(group.tank, record));
  group.grid.replaceChildren(...cards);
  group.empty.hidden = !group.records || records.length > 0;
  group.pagination.hidden = pageCount <= 1;
  group.previous.disabled = group.page === 0;
  group.next.disabled = group.page >= pageCount - 1;
  const label = (group.page + 1) + ' / ' + pageCount;
  if (group.pageNumber.textContent !== label) group.pageNumber.textContent = label;
}

function renderCatalog(recordsByTank) {
  for (const group of catalogGroups) {
    group.records = recordsByTank?.[group.tank]?.slice().reverse();
    renderCatalogPage(group);
  }
}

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

const previousTank = new URLSearchParams(location.search).get('from');
if (Object.hasOwn(tankNames, previousTank)) {
  const back = document.getElementById('catalog-back');
  back.href = './?tank=' + previousTank;
  back.setAttribute('aria-label', tankNames[previousTank] + ' 수조로 돌아가기');
  document.getElementById('catalog-mine').href = 'mine.html?' + new URLSearchParams({ from: previousTank, back: 'lab' });
  document.getElementById('catalog-add').href = 'convert.html?' + new URLSearchParams({ from: 'lab', tank: previousTank });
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
