import { changeViewerLink, encodeResearcherAvatar, readAquariumSettings, saveAquariumTitle, saveResearcherProfile } from './specimen-storage.js?v=584944abcd29';
import { mountResearcherCard, researcherFromSettings } from './researcher-profile.js?v=c620ba858068';
import { defaultAvatarId, researcherAvatars } from './researcher-avatars.js?v=c13872eff5d6';

export function setupAquariumSettings() {
  const panel = document.getElementById('mine-aquarium');
  const form = document.getElementById('mine-title-form');
  const title = document.getElementById('mine-tank-title');
  const save = document.getElementById('mine-title-save');
  const scope = document.getElementById('mine-share-scope');
  const photoScope = scope.textContent;
  const toggle = document.getElementById('mine-share-toggle');
  const shareState = document.getElementById('mine-share-state');
  const copyRow = document.getElementById('mine-share-copy-row');
  const copy = document.getElementById('mine-share-copy');
  const link = document.getElementById('mine-share-url');
  const shareStatus = document.getElementById('mine-share-status');
  const researcherCard = document.getElementById('mine-researcher-card');
  const researcherLoading = document.getElementById('mine-researcher-loading');
  const researcherEdit = document.getElementById('mine-researcher-edit');
  const researcherForm = document.getElementById('mine-researcher-form');
  const researcherFields = Object.fromEntries(['name', 'affiliation', 'website', 'email', 'instagram'].map(field =>
    [field, document.getElementById('mine-researcher-' + field)]));
  const researcherSave = document.getElementById('mine-researcher-save');
  const researcherCancel = document.getElementById('mine-researcher-cancel');
  const researcherStatus = document.getElementById('mine-researcher-status');
  const photoActions = document.getElementById('mine-researcher-photo-actions');
  const photoInput = document.getElementById('mine-researcher-photo');
  const photoPick = document.getElementById('mine-researcher-photo-pick');
  const photoReset = document.getElementById('mine-researcher-photo-reset');
  const avatarOptions = document.getElementById('mine-avatar-options');
  const avatarButtons = Object.entries(researcherAvatars).map(([avatar, { label, src }]) => {
    const button = document.createElement('button');
    const icon = new Image(44, 44);
    icon.src = src;
    icon.alt = '';
    button.type = 'button';
    button.className = 'mine-avatar-option';
    button.setAttribute('aria-label', label);
    button.append(icon);
    button.addEventListener('click', () => selectAvatar(avatar));
    avatarOptions.append(button);
    return { avatar, button };
  });
  const researcher = mountResearcherCard(researcherCard, researcherEdit);
  researcherCard.querySelector('.researcher-summary').append(photoActions);
  researcherCard.querySelector('.researcher-content').append(researcherForm, researcherStatus);
  const titleStatus = document.getElementById('mine-title-status');
  let account = null;
  let current;
  let busy = false;
  let revision = 0;
  let pendingAvatar;
  let preparingAvatar = false;
  let photoRevision = 0;

  function render() {
    // Until the settings first come in, grey blocks stand where they will be.
    const loading = busy && !current;
    panel.toggleAttribute('data-loading', loading);
    researcherLoading.hidden = !loading;
    title.disabled = save.disabled = toggle.disabled = busy || !current;
    researcherCard.hidden = !current;
    researcherEdit.disabled = researcherCancel.disabled = title.disabled;
    researcherSave.disabled = title.disabled || preparingAvatar;
    photoPick.disabled = photoInput.disabled = photoReset.disabled = title.disabled;
    const selectedAvatar = (pendingAvatar ?? current?.researcherAvatar) || defaultAvatarId;
    photoReset.hidden = selectedAvatar === defaultAvatarId;
    for (const { avatar, button } of avatarButtons) {
      button.disabled = title.disabled;
      button.setAttribute('aria-pressed', String(avatar === selectedAvatar));
    }
    for (const input of Object.values(researcherFields)) input.disabled = title.disabled;
    copy.disabled = busy;
    const token = current?.viewerToken;
    copyRow.hidden = !token;
    shareState.hidden = !current;
    shareState.toggleAttribute('data-active', Boolean(token));
    shareState.textContent = token ? '공유 중' : '공유 꺼짐';
    scope.textContent = token && !current.viewerPhotos
      ? '이 링크에서는 수조와 개체 도트, 분류체계를 볼 수 있어요. 사진도 공유하려면 링크를 끄고 새로 만들어 주세요.'
      : photoScope;
    toggle.textContent = token ? '공유 링크 끄기' : '공유 링크 만들기';
    toggle.classList.toggle('mine-share-stop', Boolean(token));
    link.value = token ? new URL('/#view=' + token, location.origin).href : '';
  }

  function fillResearcher(settings = {}) {
    ++photoRevision;
    pendingAvatar = undefined;
    preparingAvatar = false;
    photoInput.value = '';
    const profile = researcherFromSettings(settings);
    for (const [field, input] of Object.entries(researcherFields)) {
      input.value = profile[field] ?? '';
    }
    researcher.show(profile);
  }

  function setResearcherEditing(editing) {
    researcherForm.hidden = !editing;
    photoActions.hidden = !editing;
    researcherCard.classList.toggle('is-editing', editing);
    researcherEdit.setAttribute('aria-expanded', String(editing));
  }

  async function run(action, message, fillFields, feedback = titleStatus) {
    const active = ++revision;
    busy = true;
    feedback.textContent = '';
    render();
    try {
      const settings = await action();
      if (active !== revision) return;
      current = settings;
      fillFields?.(current);
      feedback.textContent = message;
      return true;
    } catch (error) {
      if (active === revision) feedback.textContent = error.message;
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
    render();
    researcherEdit.focus();
  }

  function cancelResearcherEdit() {
    fillResearcher(current);
    researcherStatus.textContent = '';
    closeResearcherEditor();
  }

  researcherEdit.addEventListener('click', () => {
    if (!researcherForm.hidden) return cancelResearcherEdit();
    researcherStatus.textContent = '';
    researcher.resetEmailFeedback();
    setResearcherEditing(true);
    researcherFields.name.focus();
  });

  researcherCancel.addEventListener('click', cancelResearcherEdit);
  photoPick.addEventListener('click', () => photoInput.click());

  function selectAvatar(avatar) {
    ++photoRevision;
    pendingAvatar = avatar;
    preparingAvatar = false;
    photoInput.value = '';
    researcherStatus.textContent = '';
    researcher.setAvatar(avatar);
    render();
  }

  photoInput.addEventListener('change', async () => {
    const [file] = photoInput.files;
    if (!file) return;
    const active = ++photoRevision;
    preparingAvatar = true;
    researcherStatus.textContent = '사진을 준비하고 있어요.';
    render();
    try {
      const avatar = await encodeResearcherAvatar(file);
      if (active !== photoRevision) return;
      selectAvatar(avatar);
    } catch (error) {
      if (active === photoRevision) researcherStatus.textContent = error.message;
    } finally {
      if (active === photoRevision) {
        preparingAvatar = false;
        photoInput.value = '';
        render();
      }
    }
  });

  photoReset.addEventListener('click', () => {
    selectAvatar('');
    photoPick.focus();
  });

  researcherForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!current || busy || preparingAvatar) return;
    const profile = Object.fromEntries(Object.entries(researcherFields).map(([field, input]) => [field, input.value.trim()]));
    profile.avatar = pendingAvatar;
    if (await run(() => saveResearcherProfile(profile), '연구자 프로필을 저장했어요.', fillResearcher, researcherStatus)) {
      closeResearcherEditor();
    }
  });

  toggle.addEventListener('click', () => {
    if (!current || busy) return;
    const enable = !current.viewerToken;
    run(() => changeViewerLink(enable), '', undefined, shareStatus);
  });

  copy.addEventListener('click', async () => {
    const value = link.value;
    try {
      await navigator.clipboard.writeText(value);
      if (link.value === value) shareStatus.textContent = '공유 링크를 복사했어요.';
    } catch {
      if (link.value !== value) return;
      link.focus();
      link.select();
      shareStatus.textContent = '선택된 링크를 복사해 주세요.';
    }
  });

  return accountKey => {
    panel.hidden = !accountKey;
    if (accountKey === account && (!accountKey || current || busy)) return;
    account = accountKey;
    ++revision;
    current = null;
    busy = false;
    title.value = titleStatus.textContent = researcherStatus.textContent = shareStatus.textContent = '';
    setResearcherEditing(false);
    fillResearcher();
    if (account) run(readAquariumSettings, '', settings => {
      title.value = settings.title;
      fillResearcher(settings);
    });
    else render();
  };
}
