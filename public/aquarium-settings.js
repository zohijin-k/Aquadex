import { changeViewerLink, readAquariumSettings, saveAquariumTitle } from './specimen-storage.js?v=5fa9141986ec';

export function setupAquariumSettings() {
  const panel = document.getElementById('mine-aquarium');
  const form = document.getElementById('mine-title-form');
  const title = document.getElementById('mine-tank-title');
  const save = document.getElementById('mine-title-save');
  const scope = document.getElementById('mine-share-scope');
  const photoScope = scope.textContent;
  const toggle = document.getElementById('mine-share-toggle');
  const copyRow = document.getElementById('mine-share-copy-row');
  const copy = document.getElementById('mine-share-copy');
  const link = document.getElementById('mine-share-url');
  const status = document.getElementById('mine-aquarium-status');
  let account = null;
  let current;
  let busy = false;
  let revision = 0;

  function render() {
    title.disabled = save.disabled = toggle.disabled = busy || !current;
    copy.disabled = busy;
    copyRow.hidden = !current?.viewerToken;
    scope.textContent = current?.viewerToken && !current.viewerPhotos
      ? '이 링크에서는 수조 문구와 개체 도트를 볼 수 있어요. 사진도 공유하려면 링크를 끄고 새로 만들어 주세요.'
      : photoScope;
    toggle.textContent = current?.viewerToken ? '관람 링크 끄기' : '관람 링크 만들기';
    link.value = current?.viewerToken ? new URL('/#view=' + current.viewerToken, location.origin).href : '';
  }

  async function run(action, message, setTitle = false) {
    const active = ++revision;
    busy = true;
    status.textContent = '';
    render();
    try {
      const settings = await action();
      if (active !== revision) return;
      current = settings;
      if (setTitle) title.value = current.title;
      status.textContent = message;
    } catch (error) {
      if (active === revision) status.textContent = error.message;
    } finally {
      if (active === revision) {
        busy = false;
        render();
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!current || busy) return;
    const value = title.value.trim();
    run(() => saveAquariumTitle(value), '', true);
  });

  toggle.addEventListener('click', () => {
    if (!current || busy) return;
    const enable = !current.viewerToken;
    run(() => changeViewerLink(enable), enable ? '관람 링크를 만들었어요.' : '관람 링크를 껐어요.');
  });

  copy.addEventListener('click', async () => {
    const value = link.value;
    try {
      await navigator.clipboard.writeText(value);
      if (link.value === value) status.textContent = '관람 링크를 복사했어요.';
    } catch {
      if (link.value !== value) return;
      link.focus();
      link.select();
      status.textContent = '선택된 링크를 복사해 주세요.';
    }
  });

  return accountKey => {
    panel.hidden = !accountKey;
    if (accountKey === account && (!accountKey || current || busy)) return;
    account = accountKey;
    ++revision;
    current = null;
    busy = false;
    title.value = status.textContent = '';
    if (account) run(readAquariumSettings, '', true);
    else render();
  };
}
