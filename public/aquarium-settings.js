import { changeViewerLink, readAquariumSettings, saveAquariumTitle, saveResearcherProfile } from './specimen-storage.js?v=06eddd1ef256';
import { mountResearcherCard, researcherFromSettings } from './researcher-profile.js?v=bf163a5dfc6d';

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
  const researcherCard = document.getElementById('mine-researcher-card');
  const researcherEdit = document.getElementById('mine-researcher-edit');
  const researcherForm = document.getElementById('mine-researcher-form');
  const researcherFields = Object.fromEntries(['name', 'affiliation', 'website', 'email', 'instagram'].map(field =>
    [field, document.getElementById('mine-researcher-' + field)]));
  const researcherSave = document.getElementById('mine-researcher-save');
  const researcherCancel = document.getElementById('mine-researcher-cancel');
  const researcher = mountResearcherCard(researcherCard, researcherEdit);
  const status = document.getElementById('mine-aquarium-status');
  let account = null;
  let current;
  let busy = false;
  let revision = 0;

  function render() {
    title.disabled = save.disabled = toggle.disabled = busy || !current;
    researcherCard.hidden = !current;
    researcherEdit.disabled = researcherSave.disabled = researcherCancel.disabled = title.disabled;
    for (const input of Object.values(researcherFields)) input.disabled = title.disabled;
    copy.disabled = busy;
    copyRow.hidden = !current?.viewerToken;
    scope.textContent = current?.viewerToken && !current.viewerPhotos
      ? '이 링크에서는 수조 문구와 개체 도트를 볼 수 있어요. 사진도 공유하려면 링크를 끄고 새로 만들어 주세요.'
      : photoScope;
    toggle.textContent = current?.viewerToken ? '공유 링크 끄기' : '공유 링크 만들기';
    link.value = current?.viewerToken ? new URL('/#view=' + current.viewerToken, location.origin).href : '';
  }

  function fillResearcher(settings = {}) {
    const profile = researcherFromSettings(settings);
    for (const [field, input] of Object.entries(researcherFields)) {
      input.value = profile[field] ?? '';
    }
    researcher.show(profile);
  }

  function setResearcherEditing(editing) {
    researcherForm.hidden = !editing;
    researcherEdit.setAttribute('aria-expanded', String(editing));
  }

  async function run(action, message, fillFields) {
    const active = ++revision;
    busy = true;
    status.textContent = '';
    render();
    try {
      const settings = await action();
      if (active !== revision) return;
      current = settings;
      fillFields?.(current);
      status.textContent = message;
      return true;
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
    run(() => saveAquariumTitle(value), '수조 문구를 저장했어요.', settings => { title.value = settings.title; });
  });

  function closeResearcherEditor() {
    setResearcherEditing(false);
    researcherEdit.focus();
  }

  researcherEdit.addEventListener('click', () => {
    if (researcherForm.hidden) {
      setResearcherEditing(true);
      researcherFields.name.focus();
    } else {
      fillResearcher(current);
      closeResearcherEditor();
    }
  });

  researcherCancel.addEventListener('click', () => {
    fillResearcher(current);
    closeResearcherEditor();
  });

  researcherForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!current || busy) return;
    const profile = Object.fromEntries(Object.entries(researcherFields).map(([field, input]) => [field, input.value.trim()]));
    if (await run(() => saveResearcherProfile(profile), '연구자 프로필을 저장했어요.', fillResearcher)) closeResearcherEditor();
  });

  toggle.addEventListener('click', () => {
    if (!current || busy) return;
    const enable = !current.viewerToken;
    run(() => changeViewerLink(enable), enable ? '공유 링크를 만들었어요.' : '공유 링크를 껐어요.');
  });

  copy.addEventListener('click', async () => {
    const value = link.value;
    try {
      await navigator.clipboard.writeText(value);
      if (link.value === value) status.textContent = '공유 링크를 복사했어요.';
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
    setResearcherEditing(false);
    fillResearcher();
    if (account) run(readAquariumSettings, '', settings => {
      title.value = settings.title;
      fillResearcher(settings);
    });
    else render();
  };
}
