import { tankNames } from './specimen-catalog.js?v=61c803f87555';
import { browserSpecimens, importBrowserSpecimens, readSession, requestLoginCode, signOut, verifyLoginCode } from './specimen-storage.js?v=5fa9141986ec';
import { setupAquariumSettings } from './aquarium-settings.js?v=6bc22c36fdfc';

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
const loginCode = get('mine-login-code');
const codeRow = get('mine-login-code-row');
const sendCode = get('mine-send-code');
const verifyCode = get('mine-verify-code');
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

function resetLoginCode() {
  codeRow.hidden = true;
  loginCode.value = '';
  loginStatus.textContent = '';
  sendCode.textContent = '로그인 코드 받기';
}

loginOpen.addEventListener('click', () => loginDialog.showModal());
loginDialog.addEventListener('close', () => (emailLogout.hidden ? loginOpen : emailLogout).focus());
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
      await syncAccount();
      if (session?.authenticated && loginDialog.open) {
        loginEmail.value = '';
        resetLoginCode();
        loginDialog.close();
      } else if (accountStatus.textContent) {
        loginStatus.textContent = accountStatus.textContent;
      }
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
