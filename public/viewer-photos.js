export async function readViewerPhoto(token, revision, index, signal) {
  const response = await fetch(`/api/viewer/photos/${revision}/${index}`, {
    cache: 'no-store', credentials: 'omit', signal,
    headers: { 'X-Aquadex-Viewer': token },
  });
  if (!response.ok) throw new Error('표본 사진을 불러오지 못했어요.');
  return response.blob();
}

export function viewerSpecimenHref(token, tank, revision) {
  const detail = new URLSearchParams({ from: tank, id: revision, return: 'catalog' });
  return 'specimen.html?' + detail + '#' + new URLSearchParams({ view: token });
}

export function mountViewerPhotos(token, parent = document.body) {
  const dialog = document.createElement('dialog');
  dialog.id = 'viewer-photo-dialog';
  dialog.className = 'viewer-photo-dialog';
  dialog.setAttribute('aria-labelledby', 'viewer-photo-name');
  dialog.innerHTML = `
    <header>
      <div class="viewer-photo-identity">
        <h2 id="viewer-photo-name"></h2>
        <i id="viewer-photo-scientific"></i>
      </div>
      <div class="viewer-photo-actions">
        <a class="viewer-photo-detail" aria-label="표본 상세 페이지 보기" title="표본 상세 페이지 보기">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6 3h8l5 5v13H6zM14 3v5h5M9 12h7M9 16h7"/>
          </svg>
        </a>
        <form method="dialog">
          <button class="photo-dialog-close" type="submit" aria-label="사진 닫기" autofocus>×</button>
        </form>
      </div>
    </header>
    <p id="viewer-photo-status" role="status" hidden></p>
    <div id="viewer-photo-gallery" class="viewer-photo-gallery"></div>
  `;
  const heading = dialog.querySelector('#viewer-photo-name');
  const detailLink = dialog.querySelector('.viewer-photo-detail');
  const subtitle = dialog.querySelector('#viewer-photo-scientific');
  const status = dialog.querySelector('#viewer-photo-status');
  const gallery = dialog.querySelector('#viewer-photo-gallery');
  let activeRequest;
  let activeRevision;
  parent.append(dialog);

  function releasePhotos() {
    activeRequest?.abort();
    activeRequest = activeRevision = undefined;
    for (const image of gallery.children) URL.revokeObjectURL(image.src);
    gallery.replaceChildren();
  }

  dialog.addEventListener('close', () => {
    if (!dialog.open) releasePhotos();
  });

  async function show(record, tank) {
    if (dialog.open || !record.photoCount) return;
    releasePhotos();
    const { scientific = '', name = '' } = record.details;
    const title = name || scientific || '등록 개체';
    heading.textContent = title;
    subtitle.textContent = scientific === title ? '' : scientific;
    detailLink.href = viewerSpecimenHref(token, tank, record.revision);
    status.textContent = '표본 사진을 불러오는 중이에요.';
    status.hidden = false;
    activeRevision = record.revision;
    dialog.showModal();

    const request = new AbortController();
    activeRequest = request;
    const photos = await Promise.allSettled(Array.from({ length: record.photoCount }, (_, index) =>
      readViewerPhoto(token, record.revision, index, request.signal)));
    if (request.signal.aborted || !dialog.open) return;

    for (const [index, photo] of photos.entries()) {
      if (photo.status !== 'fulfilled') continue;
      const image = document.createElement('img');
      image.src = URL.createObjectURL(photo.value);
      image.alt = title + ' 표본 사진 ' + (index + 1);
      gallery.append(image);
    }
    status.hidden = gallery.children.length === photos.length;
    status.textContent = gallery.children.length ? '일부 표본 사진을 불러오지 못했어요.' : '표본 사진을 불러오지 못했어요.';
  }

  function sync(stock = {}) {
    if (dialog.open && !Object.values(stock).some(records => records.some(record =>
      record.revision === activeRevision && record.photoCount))) dialog.close();
  }

  return { dialog, show, sync };
}
