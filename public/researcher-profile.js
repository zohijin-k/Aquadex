export const demoResearcher = { name: '조성희', affiliation: 'EVOSYS LAB * JBNU' };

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
  `;
  document.body.append(dialog);
  button.addEventListener('click', () => dialog.showModal());

  return {
    show({ name, affiliation } = {}) {
      dialog.querySelector('[data-researcher-name]').textContent = name || '미등록';
      dialog.querySelector('[data-researcher-affiliation]').textContent = affiliation || '미등록';
    },
    close() { dialog.close(); },
  };
}
