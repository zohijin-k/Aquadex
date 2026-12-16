import { defaultAvatarId, researcherAvatars } from './researcher-avatars.js?v=c13872eff5d6';
import { smoothSmallPicture } from './smooth-pixels.js?v=79cfed97ebb9';

const researcherAvatar = researcherAvatars[defaultAvatarId].src;
export const demoResearcher = {
  name: '예시 연구자',
  avatar: 'diver-helmet',
};

export function researcherFromSettings(settings) {
  return {
    name: settings.researcherName,
    affiliation: settings.researcherAffiliation,
    website: settings.researcherWebsite,
    email: settings.researcherEmail,
    instagram: settings.researcherInstagram,
    avatar: settings.researcherAvatar,
  };
}

function webAddress(value) {
  const url = URL.parse(value);
  return url && ['http:', 'https:'].includes(url.protocol) ? url.href : '';
}

function setContact(link, href) {
  link.hidden = !href;
  if (href) link.href = href;
  else link.removeAttribute('href');
}

export function mountResearcherCard(card, titleAction, defaultAvatar = researcherAvatar) {
  card.innerHTML = `
    <header class="researcher-titlebar">
      <span class="researcher-title" aria-hidden="true">RESEARCHER</span>
    </header>
    <div class="researcher-content">
      <div class="researcher-summary">
        <div class="researcher-avatar"><img src="${defaultAvatar}" width="54" height="54" alt=""></div>
        <div class="researcher-identity">
          <h2 dir="auto"></h2>
          <p data-researcher-affiliation dir="auto" hidden></p>
        </div>
      </div>
      <div class="researcher-contacts">
        <a data-website target="_blank" rel="noopener noreferrer" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
          웹사이트
        </a>
        <button type="button" data-email aria-label="이메일 주소 복사" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
          이메일
        </button>
        <a data-instagram target="_blank" rel="noopener noreferrer" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/></svg>
          인스타
        </a>
      </div>
      <input type="text" class="researcher-email-address" aria-label="이메일 주소" dir="ltr" readonly hidden>
    </div>
    <p class="researcher-email-status" role="status"></p>
  `;
  card.querySelector('.researcher-titlebar').append(titleAction);
  const nameHeading = card.querySelector('h2');
  const avatarImage = card.querySelector('.researcher-avatar img');
  nameHeading.id = card.id + '-heading';
  card.setAttribute('aria-labelledby', nameHeading.id);
  const affiliationText = card.querySelector('[data-researcher-affiliation]');
  const websiteLink = card.querySelector('[data-website]');
  const emailButton = card.querySelector('[data-email]');
  const emailStatus = card.querySelector('.researcher-email-status');
  const emailAddress = card.querySelector('.researcher-email-address');
  const instagramLink = card.querySelector('[data-instagram]');
  let emailTimer;
  let copyRevision = 0;

  function resetEmailFeedback() {
    ++copyRevision;
    clearTimeout(emailTimer);
    emailAddress.hidden = true;
    emailStatus.textContent = '';
  }

  function setAvatar(avatar) {
    const photo = typeof avatar === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(avatar);
    const preset = typeof avatar === 'string' && Object.hasOwn(researcherAvatars, avatar) ? researcherAvatars[avatar] : null;
    avatarImage.src = preset?.src ?? (photo ? avatar : defaultAvatar);
    const shown = avatarImage.src;
    if (photo) {
      smoothSmallPicture(avatar).then(larger => {
        if (larger && avatarImage.src === shown) avatarImage.src = larger;
      }, () => {});
    }
    avatarImage.classList.toggle('researcher-avatar-photo', photo);
    avatarImage.classList.toggle('researcher-avatar-preset', Boolean(preset) || (!photo && defaultAvatar === researcherAvatar));
  }

  emailButton.addEventListener('click', async () => {
    const value = emailAddress.value;
    if (!value) return;
    const revision = ++copyRevision;
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      // A selectable address is available when the browser denies clipboard access.
    }
    if (revision !== copyRevision || card.closest('dialog:not([open]), [hidden]')) return;
    emailStatus.textContent = copied ? '이메일 주소를 복사했어요.' : '아래 주소를 직접 복사할 수 있어요.';
    clearTimeout(emailTimer);
    emailTimer = setTimeout(() => { emailStatus.textContent = ''; }, 2000);
    emailAddress.hidden = copied;
    if (!copied) {
      emailAddress.focus();
      emailAddress.select();
    }
  });

  return {
    show({ name, affiliation, website, email, instagram, avatar } = {}) {
      nameHeading.textContent = name || '연구자';
      affiliationText.textContent = affiliation || '';
      affiliationText.hidden = !affiliation;
      setContact(websiteLink, webAddress(website));
      if (emailAddress.value !== (email ?? '')) {
        resetEmailFeedback();
        emailAddress.value = email ?? '';
      }
      emailButton.hidden = !email;
      setContact(instagramLink, webAddress(instagram));
      setAvatar(avatar);
    },
    setAvatar,
    resetEmailFeedback,
  };
}

export function mountResearcherProfile(button, { anchor = null } = {}) {
  const dialog = document.createElement('dialog');
  dialog.id = 'researcher-profile-dialog';
  dialog.className = 'researcher-profile';
  const closeForm = document.createElement('form');
  closeForm.method = 'dialog';
  closeForm.innerHTML = '<button type="submit" class="researcher-close" aria-label="연구자 정보 닫기" autofocus>X</button>';
  const { show, resetEmailFeedback } = mountResearcherCard(dialog, closeForm);
  document.body.append(dialog);

  const viewport = window.visualViewport;
  function positionInTank() {
    if (!anchor || !dialog.open) return;
    const tank = anchor.getBoundingClientRect();
    const panel = dialog.getBoundingClientRect();
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? document.documentElement.clientHeight;
    const margin = 8;
    const x = Math.min(width / 2, panel.width / 2 + margin);
    const y = Math.min(height / 2, panel.height / 2 + margin);
    const centerX = Math.max(left + x, Math.min(tank.x + tank.width / 2, left + width - x));
    const centerY = Math.max(top + y, Math.min(tank.y + tank.height / 2, top + height - y));
    dialog.style.setProperty('--researcher-center-x', centerX + 'px');
    dialog.style.setProperty('--researcher-center-y', centerY + 'px');
  }

  if (anchor) {
    const resize = new ResizeObserver(positionInTank);
    resize.observe(anchor);
    resize.observe(dialog);
    window.addEventListener('resize', positionInTank);
    window.addEventListener('scroll', positionInTank, { passive: true });
    viewport?.addEventListener('resize', positionInTank);
    viewport?.addEventListener('scroll', positionInTank);
  }

  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', dialog.id);
  button.hidden = false;
  button.addEventListener('click', () => {
    resetEmailFeedback();
    dialog.showModal();
    positionInTank();
  });
  dialog.addEventListener('close', resetEmailFeedback);

  return { show, close() { dialog.close(); } };
}
