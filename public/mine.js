import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';
import { browserSpecimens, importBrowserSpecimens, readSession, readStock, requestLoginCode, signOut, verifyLoginCode } from './specimen-storage.js?v=5fa9141986ec';
import { setupAquariumSettings } from './aquarium-settings.js?v=4e48700cec85';
import { setupSiteMenu } from './site-menu.js?v=52b8bda49113';
import { previewStock } from './specimen-preview.js?v=9a622fd8961d';

const params = new URLSearchParams(location.search);
const previewCards = params.get('preview') === 'cards';
const origin = Object.hasOwn(tankNames, params.get('from')) ? params.get('from') : null;
const fromCatalog = params.get('back') === 'lab';
const requested = params.get('filter');
let filter = Object.hasOwn(tankNames, requested) ? requested : 'all';
let stock;
let revision = 0;
let session;
let localEntries = [];
let importing = false;
const tools = document.getElementById('mine-tools');
const status = document.getElementById('mine-status');
const results = document.getElementById('mine-results');
const query = document.getElementById('mine-query');
const home = document.getElementById('mine-home');
const menu = document.getElementById('mine-menu');
const catalog = document.getElementById('mine-catalog');
const add = document.getElementById('mine-add');
const loginDialog = document.getElementById('mine-login-dialog');
const loginOpen = document.getElementById('mine-login-open');
const menuAccount = document.getElementById('mine-menu-account');
const menuName = document.getElementById('mine-menu-name');
const menuEmail = document.getElementById('mine-menu-email');
const menuDivider = document.getElementById('mine-menu-divider');
const accountNote = document.getElementById('mine-account-note');
const sitesLogin = document.getElementById('mine-sites-login');
const sitesLogout = document.getElementById('mine-sites-logout');
const emailLogin = document.getElementById('mine-email-login');
const emailLogout = document.getElementById('mine-email-logout');
const loginEmail = document.getElementById('mine-login-email');
const loginCode = document.getElementById('mine-login-code');
const codeRow = document.getElementById('mine-login-code-row');
const sendCode = document.getElementById('mine-send-code');
const verifyCode = document.getElementById('mine-verify-code');
const loginStatus = document.getElementById('mine-login-status');
const logoutStatus = document.getElementById('mine-logout-status');
const migration = document.getElementById('mine-import');
const migrationStatus = document.getElementById('mine-import-status');
const migrationButton = document.getElementById('mine-import-button');
const filters = [...document.querySelectorAll('[data-filter]')];
const showAquariumSettings = setupAquariumSettings();
const compactCards = window.matchMedia('(max-width: 540px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const cardOffsets = new Map();

if (origin) {
  home.href = './?tank=' + origin;
  catalog.href = 'lab.html?from=' + origin;
}
setupSiteMenu(menu);
for (const link of [catalog, add]) {
  link.addEventListener('click', () => { menu.open = false; });
}
loginOpen.addEventListener('click', () => {
  menu.open = false;
  loginDialog.showModal();
});
loginDialog.addEventListener('close', () => menu.querySelector('summary').focus());

function updateAddLink() {
  const params = new URLSearchParams({ from: 'mine' });
  if (origin) params.set('tank', origin);
  if (fromCatalog) params.set('back', 'lab');
  if (filter !== 'all') {
    params.set('filter', filter);
    params.set('water', filter);
  }
  add.href = 'convert.html?' + params;
}

function specimenNames(record) {
  const entry = speciesCatalog[record.species];
  const names = record.details ?? entry;
  const scientific = names?.scientific || '';
  return { name: names?.name || scientific || '등록 개체', scientific };
}

function detailLink(tank, id) {
  const destination = new URLSearchParams({ from: tank, id, return: 'mine' });
  if (origin) destination.set('mineTank', origin);
  if (filter !== 'all') destination.set('filter', filter);
  if (fromCatalog) destination.set('back', 'lab');
  return 'specimen.html?' + destination;
}

function specimenRow(tank, record) {
  const { name, scientific } = specimenNames(record);
  const row = document.createElement('li');
  row.className = 'mine-row';

  const detail = document.createElement(previewCards ? 'div' : 'a');
  detail.className = 'mine-detail';
  if (!previewCards) detail.href = detailLink(tank, record.id);
  const stage = document.createElement('span');
  stage.className = 'mine-dot';
  const dot = document.createElement('img');
  dot.src = record.sprite;
  dot.alt = '';
  dot.loading = 'lazy';
  stage.append(dot);

  const info = document.createElement('span');
  info.className = 'mine-item-info';
  const label = document.createElement(scientific === name ? 'i' : 'span');
  label.className = 'mine-name';
  label.textContent = name;
  info.append(label);
  if (scientific && scientific !== name) {
    const subtitle = document.createElement('i');
    subtitle.className = 'mine-scientific';
    subtitle.textContent = scientific;
    info.append(subtitle);
  }
  detail.append(stage, info);

  row.append(detail);
  return row;
}

function specimenPages(tank, records, pageSize) {
  const track = document.createElement('div');
  track.className = 'mine-pages';
  track.id = 'mine-pages-' + tank;
  const pageCount = Math.ceil(records.length / pageSize);
  const pages = Array.from({ length: pageCount }, (_, index) => {
    const list = document.createElement('ul');
    list.setAttribute('aria-label', tankNames[tank] + ' 개체 ' + (index + 1) + '페이지');
    const start = index * pageSize;
    list.append(...records.slice(start, start + pageSize).map(record => specimenRow(tank, record)));
    return list;
  });
  track.append(...pages);
  return { track, pages };
}

function pageControl(tank, step, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pixel-outline mine-page-control';
  button.dataset.direction = step < 0 ? 'previous' : 'next';
  button.setAttribute('aria-label', tankNames[tank] + ' ' + label + ' 카드');
  button.setAttribute('aria-controls', 'mine-pages-' + tank);
  const arrow = document.createElement('span');
  arrow.className = 'mine-page-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  button.append(arrow);
  return button;
}

function connectPagination(tank, track, pages, pageSize) {
  const controls = document.createElement('nav');
  controls.className = 'mine-pagination';
  controls.setAttribute('aria-label', tankNames[tank] + ' 카드 페이지');
  const previous = pageControl(tank, -1, '이전');
  const next = pageControl(tank, 1, '다음');
  const number = document.createElement('span');
  number.setAttribute('role', 'status');
  controls.append(previous, number, next);

  let current = -1;
  function update(page) {
    if (page === current) return;
    current = page;
    cardOffsets.set(tank, current * pageSize);
    pages.forEach((list, index) => { list.inert = index !== current; });
    previous.setAttribute('aria-disabled', String(current === 0));
    next.setAttribute('aria-disabled', String(current === pages.length - 1));
    number.textContent = (current + 1) + ' / ' + pages.length;
  }

  function advance(step) {
    const target = current + step;
    if (target < 0 || target >= pages.length) return;
    track.scrollTo({ left: target * track.clientWidth, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }

  previous.addEventListener('click', () => advance(-1));
  next.addEventListener('click', () => advance(1));
  track.addEventListener('scroll', () => {
    const page = Math.round(track.scrollLeft / track.clientWidth);
    if (page >= 0 && page < pages.length) update(page);
  }, { passive: true });

  const savedPage = Math.floor((cardOffsets.get(tank) ?? 0) / pageSize);
  update(Math.min(savedPage, pages.length - 1));
  return {
    controls,
    restore() { track.scrollLeft = current * track.clientWidth; },
  };
}

function aquariumGroup(tank, records, emptyMessage) {
  const frame = document.createElement('div');
  frame.className = 'mine-group-frame';
  const section = document.createElement('section');
  section.className = 'mine-group';
  section.dataset.water = tank;
  const header = document.createElement('header');
  const title = document.createElement('h3');
  const indicator = document.createElement('span');
  indicator.className = 'water-dot';
  indicator.setAttribute('aria-hidden', 'true');
  title.append(indicator, tankNames[tank]);
  const link = document.createElement('a');
  link.href = './?tank=' + tank;
  link.textContent = '수조 보기';
  link.setAttribute('aria-label', tankNames[tank] + ' 수조 보기');
  header.append(title, link);
  section.append(header);
  frame.append(section);
  if (!records.length) {
    const empty = document.createElement('p');
    empty.className = 'mine-group-empty';
    empty.textContent = emptyMessage;
    section.append(empty);
    cardOffsets.delete(tank);
    return { frame };
  }
  const pageSize = compactCards.matches ? 4 : 8;
  const { track, pages } = specimenPages(tank, records, pageSize);
  section.append(track);
  if (pages.length === 1) {
    cardOffsets.delete(tank);
    return { frame };
  }

  const { controls, restore } = connectPagination(tank, track, pages, pageSize);
  frame.append(controls);
  return { frame, restore };
}

function searchForm(value) {
  return value.normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g, ' ').trim();
}

function render() {
  if (!stock) return;
  const term = searchForm(query.value);
  const total = Object.values(stock).reduce((sum, records) => sum + records.length, 0);
  tools.hidden = false;
  query.closest('.mine-search').hidden = total === 0;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(filter === key));
    button.querySelector('.mine-count').textContent = key === 'all' ? total : stock[key].length;
  }

  const groups = [];
  let found = 0;
  for (const [tank, allRecords] of Object.entries(stock)) {
    if (filter !== 'all' && filter !== tank) continue;
    const records = [...allRecords].reverse().filter(record => {
      const { name, scientific } = specimenNames(record);
      return searchForm(name + ' ' + scientific).includes(term);
    });
    found += records.length;
    const emptyMessage = term && allRecords.length
      ? '검색어와 일치하는 개체가 없어요.'
      : '아직 등록한 개체가 없어요.';
    groups.push(aquariumGroup(tank, records, emptyMessage));
  }
  results.replaceChildren(...groups.map(group => group.frame));
  for (const group of groups) group.restore?.();
  status.classList.add('visually-hidden');
  status.textContent = found + '마리';
}

for (const button of filters) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    const url = new URL(location.href);
    if (filter === 'all') url.searchParams.delete('filter');
    else url.searchParams.set('filter', filter);
    history.replaceState(null, '', url);
    updateAddLink();
    render();
  });
}
query.addEventListener('input', () => {
  cardOffsets.clear();
  render();
});
compactCards.addEventListener('change', render);

function updateMenuAccount(account) {
  const email = account?.email ?? '';
  const name = account?.name ?? '';
  menuAccount.hidden = !account;
  menuName.hidden = !name || name === email;
  menuName.textContent = menuName.hidden ? '' : name;
  menuEmail.textContent = email;
  loginOpen.hidden = !!account;
  menuDivider.hidden = false;
}

function renderSession() {
  const signedIn = session?.authenticated === true;
  const emailAuth = session?.authProvider === 'email';
  showAquariumSettings(signedIn ? session.accountKey : null, emailAuth);
  add.hidden = !signedIn;
  updateMenuAccount(signedIn ? session : null);
  accountNote.hidden = true;

  const returnTo = '?return_to=' + encodeURIComponent('/mine' + location.search);
  sitesLogin.href = '/signin-with-chatgpt' + returnTo;
  sitesLogout.href = '/signout-with-chatgpt' + returnTo;
  sitesLogin.hidden = signedIn || emailAuth;
  sitesLogout.hidden = !signedIn || emailAuth;
  emailLogout.hidden = !emailAuth || !signedIn;
  emailLogin.hidden = !emailAuth || signedIn;
  if (signedIn) resetLoginCode();
}

function clearCollection(message) {
  stock = null;
  cardOffsets.clear();
  results.replaceChildren();
  tools.hidden = true;
  status.classList.remove('visually-hidden');
  status.textContent = message;
}

async function syncStock() {
  if (importing) return;
  const request = ++revision;
  try {
    const current = await readSession();
    if (request !== revision) return;
    session = current;
    renderSession();
    if (!session.authenticated) {
      localEntries = [];
      migration.hidden = true;
      clearCollection('로그인하면 등록 개체가 여기에 표시돼요.');
      return;
    }

    if (previewCards) {
      migration.hidden = true;
      document.getElementById('mine-collection-title').textContent = '등록 개체 · 예시';
      stock = previewStock(10, { numbered: true });
      render();
      return;
    }

    const [collection, browser] = await Promise.allSettled([
      readStock(),
      browserSpecimens(session.accountKey),
    ]);
    if (request !== revision) return;
    if (collection.status === 'fulfilled') {
      stock = collection.value;
      render();
    } else {
      clearCollection(collection.reason.message);
    }
    localEntries = browser.status === 'fulfilled' ? browser.value : [];
    migration.hidden = !localEntries.length;
    migrationStatus.textContent = localEntries.length
      ? '이 브라우저에 저장된 개체 ' + localEntries.length + '마리와 사진을 계정으로 옮길 수 있어요.'
      : '';
    migrationButton.hidden = false;
    migrationButton.disabled = !localEntries.length;
  } catch {
    if (request !== revision) return;
    add.hidden = sitesLogin.hidden = sitesLogout.hidden = migration.hidden = true;
    emailLogin.hidden = emailLogout.hidden = true;
    updateMenuAccount(null);
    showAquariumSettings(null);
    accountNote.textContent = '계정을 확인하지 못했어요. 페이지를 다시 열어 주세요.';
    accountNote.hidden = false;
    clearCollection('계정의 등록 개체를 불러오지 못했어요.');
  }
}

function resetLoginCode() {
  codeRow.hidden = true;
  loginCode.value = '';
  loginStatus.textContent = '';
  sendCode.textContent = '로그인 코드 받기';
}

loginEmail.addEventListener('input', resetLoginCode);
emailLogin.addEventListener('submit', async event => {
  event.preventDefault();
  if (sendCode.disabled) return;
  const email = loginEmail.value.trim();
  const verify = !codeRow.hidden && (event.submitter === verifyCode || document.activeElement === loginCode);
  sendCode.disabled = verifyCode.disabled = loginEmail.readOnly = true;
  loginStatus.textContent = '';
  try {
    if (verify) {
      await verifyLoginCode(email, loginCode.value.trim());
      loginEmail.value = '';
      await syncStock();
      if (session?.authenticated && loginDialog.open) loginDialog.close();
    } else {
      await requestLoginCode(email);
      codeRow.hidden = false;
      sendCode.textContent = '코드 다시 받기';
      loginStatus.textContent = '이메일에 보낸 숫자 코드를 입력해 주세요.';
      loginCode.focus();
    }
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    sendCode.disabled = verifyCode.disabled = loginEmail.readOnly = false;
  }
});

loginCode.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  emailLogin.requestSubmit(verifyCode);
});

emailLogout.addEventListener('click', async () => {
  if (emailLogout.disabled) return;
  emailLogout.disabled = true;
  logoutStatus.textContent = '';
  try {
    await signOut();
    await syncStock();
  } catch (error) {
    logoutStatus.textContent = error.message;
  } finally {
    emailLogout.disabled = false;
  }
});

migrationButton.addEventListener('click', async () => {
  if (importing || !session?.authenticated || !localEntries.length) return;
  importing = true;
  ++revision;
  migrationButton.disabled = true;
  const total = localEntries.length;
  const announceProgress = done => {
    migrationStatus.textContent = '개체와 사진을 계정으로 옮기는 중입니다. ' + done + '/' + total;
  };
  announceProgress(0);
  try {
    await importBrowserSpecimens(session.accountKey, localEntries, announceProgress);
    stock = await readStock();
    localEntries = [];
    render();
    migrationStatus.textContent = total + '마리의 개체와 사진을 계정으로 옮겼어요.';
    migrationButton.hidden = true;
  } catch (error) {
    migrationStatus.textContent = error.message || '기록을 옮기지 못했어요. 다시 시도해 주세요.';
    migrationButton.disabled = false;
  } finally {
    importing = false;
  }
});

updateAddLink();
window.addEventListener('pageshow', syncStock);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncStock();
});
