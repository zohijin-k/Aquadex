import { speciesCatalog } from './specimen-catalog.js?v=8fa279daabf8';
import { previewSpecimenHref } from './specimen-preview.js?v=f36e95130db3';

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

export function mountSpecimenPhotos(token, parent, { example = false } = {}) {
  const dialog = document.createElement('dialog');
  dialog.id = 'viewer-photo-dialog';
  dialog.className = 'viewer-photo-dialog';
  dialog.setAttribute('aria-labelledby', 'viewer-photo-name');
  dialog.innerHTML = `
    <header>
      <div class="viewer-photo-identity">
        <h2 id="viewer-photo-name" tabindex="-1" autofocus></h2>
        <i id="viewer-photo-scientific"></i>
      </div>
      <div class="viewer-photo-actions">
        <a class="viewer-photo-detail" aria-label="표본 상세 페이지 보기" title="표본 상세 페이지 보기">
          <span class="pixel-icon icon-book" aria-hidden="true"></span>
        </a>
        <form method="dialog">
          <button class="photo-dialog-close" type="submit" aria-label="사진 닫기"><img class="viewer-photo-close-icon" src="assets/ui-close.svg?v=05924138069a" alt="" width="24" height="24"></button>
        </form>
      </div>
    </header>
    <p id="viewer-photo-status" role="status" hidden></p>
    <div id="viewer-photo-gallery" class="viewer-photo-gallery"></div>
    <p class="viewer-photo-credit" hidden><a data-photo-source></a> <a data-photo-license hidden></a></p>
  `;
  const heading = dialog.querySelector('#viewer-photo-name');
  const detailLink = dialog.querySelector('.viewer-photo-detail');
  const subtitle = dialog.querySelector('#viewer-photo-scientific');
  const status = dialog.querySelector('#viewer-photo-status');
  const gallery = dialog.querySelector('#viewer-photo-gallery');
  const credit = dialog.querySelector('.viewer-photo-credit');
  let activeRequest;
  let activeRevision;
  parent.append(dialog);

  function hasPhotos(record) {
    if (example) return Boolean(speciesCatalog[record.species]?.specimenPhoto);
    return token === null ? record.gallery?.length > 0 : record.photoCount > 0;
  }

  function specimenHref(record, tank) {
    if (example) return previewSpecimenHref(record, tank);
    if (token !== null) return viewerSpecimenHref(token, tank, record.revision);
    return 'specimen.html?' + new URLSearchParams({ from: tank, id: record.id });
  }

  function releasePhotos() {
    activeRequest?.abort();
    activeRequest = activeRevision = undefined;
    for (const image of gallery.querySelectorAll('img')) URL.revokeObjectURL(image.src);
    gallery.replaceChildren();
    status.classList.remove('visually-hidden');
  }

  dialog.addEventListener('close', () => {
    if (!dialog.open) releasePhotos();
  });

  async function show(record, tank) {
    if (dialog.open || !hasPhotos(record)) return;
    releasePhotos();
    const { scientific = '', name = '' } = record.details;
    const title = name || scientific || '등록 개체';
    heading.textContent = title;
    heading.classList.toggle('scientific-title', title === scientific);
    subtitle.textContent = scientific === title ? '' : scientific;
    detailLink.href = specimenHref(record, tank);
    const reference = example ? speciesCatalog[record.species].specimenPhoto : null;
    credit.hidden = !reference;
    if (reference) {
      const source = credit.querySelector('[data-photo-source]');
      source.href = reference.source;
      source.textContent = reference.credit;
      const license = credit.querySelector('[data-photo-license]');
      license.hidden = !reference.license;
      if (reference.license) {
        license.href = reference.license;
        license.textContent = reference.licenseLabel;
      }
    }
    // The words stay for screen readers; the eye sees a grey frame where each photo will be.
    status.textContent = '표본 사진을 불러오는 중이에요.';
    status.classList.add('visually-hidden');
    status.hidden = false;
    activeRevision = record.revision;
    const expected = reference ? 1 : token === null ? record.gallery.length : record.photoCount;
    const frames = Array.from({ length: expected }, () => {
      const frame = document.createElement('span');
      frame.className = 'skeleton';
      frame.setAttribute('aria-hidden', 'true');
      return frame;
    });
    gallery.replaceChildren(...frames);
    dialog.showModal();

    const request = new AbortController();
    activeRequest = request;
    const downloads = token === null
      ? (reference ? [reference.url] : record.gallery).map(async url => {
        const response = await fetch(url, { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw new Error('표본 사진을 불러오지 못했어요.');
        return response.blob();
      })
      : Array.from({ length: record.photoCount }, (_, index) =>
        readViewerPhoto(token, record.revision, index, request.signal));
    // Each photo takes its frame's place as soon as it arrives, so the first is seen before the last is in.
    const photos = await Promise.allSettled(downloads.map(async (download, index) => {
      const blob = await download;
      if (request.signal.aborted || !dialog.open) return;
      const image = document.createElement('img');
      image.src = URL.createObjectURL(blob);
      image.alt = reference?.alt ?? title + ' 표본 사진 ' + (index + 1);
      frames[index].replaceWith(image);
    }));
    if (request.signal.aborted || !dialog.open) return;

    for (const frame of frames) frame.remove();
    const shown = gallery.querySelectorAll('img').length;
    status.classList.remove('visually-hidden');
    status.hidden = shown === photos.length;
    status.textContent = shown ? '일부 표본 사진을 불러오지 못했어요.' : '표본 사진을 불러오지 못했어요.';
  }

  function sync(stock = {}) {
    if (dialog.open && !Object.values(stock).some(records => records.some(record =>
      record.revision === activeRevision && hasPhotos(record)))) dialog.close();
  }

  return { dialog, show, sync, hasPhotos, specimenHref };
}
