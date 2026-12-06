export const demoResearcher = {
  name: '조성희',
  affiliation: 'EVOSYS LAB · JBNU',
  website: 'https://josunghee04.github.io/',
  email: 'sunghea0618@naver.com',
  instagram: 'https://www.instagram.com/skittles_shrimp',
};

export function researcherFromSettings(settings) {
  return {
    name: settings.researcherName,
    affiliation: settings.researcherAffiliation,
    website: settings.researcherWebsite,
    email: settings.researcherEmail,
    instagram: settings.researcherInstagram,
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

export function mountResearcherProfile(button) {
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'researcher-profile-dialog');

  const dialog = document.createElement('dialog');
  dialog.id = 'researcher-profile-dialog';
  dialog.className = 'researcher-profile';
  dialog.setAttribute('aria-labelledby', 'researcher-profile-heading');
  dialog.innerHTML = `
    <header class="researcher-titlebar">
      <span class="researcher-title" aria-hidden="true">RESEARCHER</span>
      <form method="dialog">
        <button type="submit" class="researcher-close" aria-label="연구자 정보 닫기" autofocus>X</button>
      </form>
    </header>
    <div class="researcher-content">
      <div class="researcher-summary">
        <div class="researcher-avatar"><img src="assets/researcher-logo.png" width="38" height="38" alt=""></div>
        <div class="researcher-identity">
          <h2 id="researcher-profile-heading" dir="auto"></h2>
          <p data-researcher-affiliation dir="auto" hidden></p>
        </div>
      </div>
      <div class="researcher-contacts">
        <a data-website target="_blank" rel="noopener noreferrer" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
          웹사이트
        </a>
        <button type="button" data-email aria-label="이메일 주소 복사" aria-controls="researcher-email-actions" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
          이메일
        </button>
        <a data-instagram target="_blank" rel="noopener noreferrer" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/></svg>
          인스타
        </a>
      </div>
      <div class="researcher-email-actions" id="researcher-email-actions" hidden>
        <p data-email-status role="status"></p>
        <a data-email-compose>메일 보내기</a>
        <input type="text" data-email-address aria-label="이메일 주소" dir="ltr" readonly hidden>
      </div>
    </div>
  `;
  document.body.append(dialog);
  button.hidden = false;
  const nameHeading = dialog.querySelector('h2');
  const affiliationText = dialog.querySelector('[data-researcher-affiliation]');
  const websiteLink = dialog.querySelector('[data-website]');
  const emailButton = dialog.querySelector('[data-email]');
  const emailActions = dialog.querySelector('#researcher-email-actions');
  const emailStatus = dialog.querySelector('[data-email-status]');
  const emailCompose = dialog.querySelector('[data-email-compose]');
  const emailAddress = dialog.querySelector('[data-email-address]');
  const instagramLink = dialog.querySelector('[data-instagram]');

  function hideEmailActions() {
    emailActions.hidden = emailAddress.hidden = true;
    emailStatus.textContent = '';
  }

  button.addEventListener('click', () => {
    hideEmailActions();
    dialog.showModal();
  });
  emailButton.addEventListener('click', async () => {
    const value = emailAddress.value;
    if (!value) return;
    emailActions.hidden = false;
    emailStatus.textContent = '주소를 복사하는 중이에요.';
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      // A selectable address is available when the browser denies clipboard access.
    }
    if (!dialog.open || emailActions.hidden || emailAddress.value !== value) return;
    emailStatus.textContent = copied ? '이메일 주소를 복사했어요.' : '아래 주소를 직접 복사할 수 있어요.';
    emailAddress.hidden = copied;
    if (!copied) {
      emailAddress.focus();
      emailAddress.select();
    }
  });

  return {
    show({ name, affiliation, website, email, instagram } = {}) {
      nameHeading.textContent = name || '연구자';
      affiliationText.textContent = affiliation || '';
      affiliationText.hidden = !affiliation;
      setContact(websiteLink, webAddress(website));
      if (emailAddress.value !== (email ?? '')) {
        hideEmailActions();
        emailAddress.value = email ?? '';
      }
      emailButton.hidden = !email;
      setContact(emailCompose, email ? 'mailto:' + encodeURIComponent(email).replace('%40', '@') : '');
      setContact(instagramLink, webAddress(instagram));
    },
    close() { dialog.close(); },
  };
}
