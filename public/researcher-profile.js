export const demoResearcher = {
  name: '조성희',
  affiliation: 'EVOSYS LAB * JBNU',
  website: 'https://josunghee04.github.io/',
  email: 'sunghea0618@naver.com',
  instagram: 'https://www.instagram.com/skittles_shrimp',
};

function webAddress(value) {
  const url = URL.parse(value);
  return url && ['http:', 'https:'].includes(url.protocol) ? url.href : '';
}

function setContact(link, href) {
  link.hidden = !href;
  if (href) link.href = href;
  else link.removeAttribute('href');
}

export function mountResearcherProfile(link) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = link.className;
  button.title = '연구자 프로필';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'researcher-profile-dialog');
  button.append(...link.childNodes);
  link.replaceWith(button);

  const dialog = document.createElement('dialog');
  dialog.id = 'researcher-profile-dialog';
  dialog.className = 'viewer-photo-dialog researcher-profile';
  dialog.setAttribute('aria-labelledby', 'researcher-profile-heading');
  dialog.innerHTML = `
    <header>
      <h2 id="researcher-profile-heading">연구자 프로필</h2>
      <form method="dialog">
        <button type="submit" class="pixel-outline pixel-icon-button" aria-label="프로필 닫기" autofocus>×</button>
      </form>
    </header>
    <dl>
      <dt>이름</dt>
      <dd data-researcher-name dir="auto"></dd>
      <dt>소속</dt>
      <dd data-researcher-affiliation dir="auto"></dd>
    </dl>
    <div class="researcher-contacts">
      <a class="pixel-outline pixel-icon-button" data-website aria-label="연구자 홈페이지" title="연구자 홈페이지" target="_blank" rel="noopener noreferrer" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
      </a>
      <a class="pixel-outline pixel-icon-button" data-email aria-label="이메일 보내기" title="이메일 보내기" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
      </a>
      <a class="pixel-outline pixel-icon-button" data-instagram aria-label="Instagram" title="Instagram" target="_blank" rel="noopener noreferrer" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/></svg>
      </a>
    </div>
  `;
  document.body.append(dialog);
  button.addEventListener('click', () => dialog.showModal());
  const websiteLink = dialog.querySelector('[data-website]');
  const emailLink = dialog.querySelector('[data-email]');
  const instagramLink = dialog.querySelector('[data-instagram]');

  return {
    show({ name, affiliation, website, email, instagram } = {}) {
      dialog.querySelector('[data-researcher-name]').textContent = name || '미등록';
      dialog.querySelector('[data-researcher-affiliation]').textContent = affiliation || '미등록';
      setContact(websiteLink, webAddress(website));
      setContact(emailLink, email ? 'mailto:' + encodeURIComponent(email).replace('%40', '@') : '');
      setContact(instagramLink, webAddress(instagram));
    },
    close() { dialog.close(); },
  };
}
