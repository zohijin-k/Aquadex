import { tankNames } from './specimen-catalog.js?v=61c803f87555';
import { browserSpecimens, importBrowserSpecimens, readSession, signInWithPassword, signOut } from './specimen-storage.js?v=21a6c7ae2d95';
import { setupAquariumSettings } from './aquarium-settings.js?v=3ba34b151725';

const params = new URLSearchParams(location.search);
const isPreview = ['account', 'cards', 'collection'].includes(params.get('preview'));
const isViewer = new URLSearchParams(location.hash.slice(1)).has('view');
const originTank = params.get('from');
const get = id => document.getElementById(id);
const loginDialog = get('mine-login-dialog');
const loginOpen = get('mine-login-open');
const accountName = get('mine-account-name');
const accountEmail = get('mine-account-email');
const accountStatus = get('mine-account-status');
const emailLogin = get('mine-email-login');
const emailLogout = get('mine-email-logout');
const loginEmail = get('mine-login-email');
const loginPassword = get('mine-login-password');
const loginSubmit = get('mine-submit-login');
const loginStatus = get('mine-login-status');
const migration = get('mine-import');
const migrationStatus = get('mine-import-status');
const migrationButton = get('mine-import-button');
const showAquariumSettings = setupAquariumSettings();
let revision = 0;
let session;
let localEntries = [];
let importing = false;

const homeParams = new URLSearchParams();
const catalogParams = new URLSearchParams();
if (Object.hasOwn(tankNames, originTank)) {
  homeParams.set('tank', originTank);
  catalogParams.set('from', originTank);
}
if (homeParams.size) get('mine-home').href = './?' + homeParams;
if (catalogParams.size) get('mine-catalog').href = 'lab.html?' + catalogParams;

function renderSession() {
  const account = session?.authenticated ? session : null;
  accountName.textContent = account?.name || account?.email || '로그인해 주세요';
  accountEmail.textContent = account?.email ?? '';
  accountEmail.hidden = !account?.email || account.email === accountName.textContent;
  loginOpen.hidden = Boolean(account);
  emailLogout.hidden = !account;
  showAquariumSettings(account?.accountKey ?? null);
}

async function syncAccount() {
  if (importing) return;
  const request = ++revision;
  try {
    const current = await readSession();
    if (request !== revision) return;
    session = current;
    accountStatus.textContent = '';
    renderSession();
    localEntries = [];
    migration.hidden = true;
    if (!session.authenticated) return;

    const entries = await browserSpecimens(session.accountKey).catch(() => []);
    if (request !== revision || !entries.length) return;
    localEntries = entries;
    migration.hidden = false;
    migrationButton.hidden = migrationButton.disabled = false;
    migrationStatus.textContent = '이 브라우저에 저장된 개체 ' + entries.length + '마리를 계정으로 옮길 수 있어요.';
  } catch {
    if (request !== revision) return;
    session = null;
    localEntries = [];
    migration.hidden = true;
    renderSession();
    accountStatus.textContent = '계정을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }
}

loginOpen.addEventListener('click', () => {
  loginStatus.textContent = '';
  loginDialog.showModal();
  loginEmail.focus();
});
loginDialog.addEventListener('close', () => {
  loginPassword.value = '';
  (emailLogout.hidden ? loginOpen : emailLogout).focus();
});
emailLogin.addEventListener('submit', async event => {
  event.preventDefault();
  if (loginSubmit.disabled) return;
  loginSubmit.disabled = loginEmail.readOnly = loginPassword.readOnly = true;
  loginStatus.textContent = '';
  try {
    await signInWithPassword(loginEmail.value.trim(), loginPassword.value);
    await syncAccount();
    if (session?.authenticated) {
      loginEmail.value = '';
      if (loginDialog.open) loginDialog.close();
    } else if (accountStatus.textContent) {
      loginStatus.textContent = accountStatus.textContent;
    }
  } catch (error) {
    loginStatus.textContent = error.message;
    if (loginDialog.open) loginPassword.focus();
  } finally {
    loginPassword.value = '';
    loginSubmit.disabled = loginEmail.readOnly = loginPassword.readOnly = false;
  }
});

emailLogout.addEventListener('click', async () => {
  if (emailLogout.disabled) return;
  emailLogout.disabled = true;
  accountStatus.textContent = '';
  try {
    await signOut();
    ++revision;
    session = null;
    localEntries = [];
    migration.hidden = true;
    renderSession();
    loginOpen.focus();
  } catch (error) {
    accountStatus.textContent = error.message;
  } finally {
    emailLogout.disabled = false;
  }
});

migrationButton.addEventListener('click', async () => {
  if (importing || !session?.authenticated || !localEntries.length) return;
  importing = true;
  ++revision;
  migrationButton.disabled = emailLogout.disabled = true;
  const total = localEntries.length;
  const announceProgress = done => {
    migrationStatus.textContent = '개체와 사진을 계정으로 옮기는 중입니다. ' + done + '/' + total;
  };
  announceProgress(0);
  try {
    await importBrowserSpecimens(session.accountKey, localEntries, announceProgress);
    localEntries = [];
    migration.hidden = true;
    accountStatus.textContent = total + '마리의 개체와 사진을 계정으로 옮겼어요.';
  } catch (error) {
    migrationStatus.textContent = error.message || '기록을 옮기지 못했어요. 다시 시도해 주세요.';
    migrationButton.disabled = false;
  } finally {
    importing = emailLogout.disabled = false;
  }
});

if (isViewer) {
  document.body.hidden = true;
  location.replace('./?' + homeParams + location.hash);
} else if (isPreview) {
  document.body.hidden = true;
  const fromCatalog = params.get('back') === 'lab';
  const destination = fromCatalog ? catalogParams : homeParams;
  destination.set('preview', fromCatalog ? 'catalog' : 'aquarium');
  location.replace((fromCatalog ? 'lab.html?' : './?') + destination);
} else {
  window.addEventListener('pageshow', syncAccount);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncAccount();
  });
}
