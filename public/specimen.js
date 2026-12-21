import { normalizeDisplaySize } from './display-size.js?v=9fdd7c8b0b82';
import { encodeSpriteImage, findPhotoCutout, illustrateCutout, pixelateOutline, readPhoto, renderCutoutDots, renderPixelPhoto, renderSprite, rotateSprite } from './sprite-renderer.js?v=4be6cc5c2933';
import { speciesCatalog, speciesTaxonomy, tankNames } from './specimen-catalog.js?v=8fa279daabf8';
import { encodePhoto, readStock, readViewer, removeSpecimen, updatePhotoSpecimen } from './specimen-storage.js?v=06dc4a7d6e25';
import { previewStock } from './specimen-preview.js?v=f36e95130db3';
import { readViewerPhoto } from './viewer-photos.js?v=9b93ffd9dbc7';
import { returnToCatalogPlace } from './catalog-place.js?v=0e0527436a1d';
import { mountConnectionNotice } from './connection.js?v=100dcb444778';
import { markBusy, nextPaint } from './stage-busy.js?v=c246cfde5515';
import { segmentPhoto } from './segment-photo.js?v=13fc8423beb8';

const get = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const viewerToken = new URLSearchParams(location.hash.slice(1)).get('view');
const isViewer = viewerToken !== null;
const key = params.get('species');
const from = params.get('from');
const returnTank = params.get('tank');
const isCatalogPreview = !isViewer && params.get('preview') === 'catalog';
const fromMine = !isViewer && params.get('return') === 'mine' && Object.hasOwn(tankNames, from);
const home = get('specimen-home');
const catalogLink = get('specimen-lab');
const feedback = get('specimen-status');
const galleryLimit = 3;
const backdropKey = 'aquadex-specimen-backdrop';
const ranks = ['계', '문', '강', '목', '아목', '하목', '상과', '과', '속', '종', '아종'];
const italicRanks = new Set(['속', '종', '아종']);
const rankPrefix = new RegExp('^\\s*(' + ranks.join('|') + ')\\s*[:：]\\s*');
const rankSuffixes = [...ranks].sort((first, second) => second.length - first.length);
const scientificRanks = [
  [/^(Pleocyemata|Dendrobranchiata)$/i, '아목'],
  [/^[A-Za-z]+oidea$/i, '상과'],
  [/^[A-Za-z]+idae$/i, '과'],
  [/^[A-Z][a-z]+ [a-z-]+ [a-z-]+$/, '아종'],
  [/^[A-Z][a-z]+ [a-z-]+$/, '종'],
];
const commonTaxa = new Map([
  ['동물계', 'Animalia'], ['절지동물문', 'Arthropoda'], ['연갑강', 'Malacostraca'],
  ['십각목', 'Decapoda'], ['게하목', 'Brachyura'], ['생이하목', 'Caridea'],
  ['새뱅이과', 'Atyidae'], ['새뱅이속', 'Neocaridina'],
]);

const homeTank = from === 'lab' ? returnTank : from;
if (Object.hasOwn(tankNames, homeTank)) {
  const homeParams = new URLSearchParams({ tank: homeTank });
  const catalogParams = new URLSearchParams({ from: homeTank });
  if (isCatalogPreview) {
    homeParams.set('preview', 'aquarium');
    catalogParams.set('preview', 'catalog');
  }
  home.href = './?' + homeParams;
  catalogLink.href = 'lab.html?' + catalogParams;
}
let afterRemoval = home.href;
if (params.get('return') === 'overview') catalogLink.hash = 'compare';
if (params.get('return') === 'catalog') afterRemoval = catalogLink.href;

if (isViewer) {
  const hash = new URLSearchParams({ view: viewerToken });
  home.hash = catalogLink.hash = hash;
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
}

if (fromMine) {
  const destination = new URLSearchParams();
  const mineTank = params.get('mineTank');
  const filter = params.get('filter');
  if (Object.hasOwn(tankNames, mineTank)) destination.set('from', mineTank);
  if (Object.hasOwn(tankNames, filter)) destination.set('filter', filter);
  if (params.get('back') === 'lab') destination.set('back', 'lab');
  afterRemoval = destination.size ? 'mine.html?' + destination : 'mine.html';
}

const specimenId = params.get('id');
catalogLink.addEventListener('click', () => returnToCatalogPlace(specimenId));

const connectionNotice = mountConnectionNotice();
function openSpecimen() {
  showSpecimen().then(() => connectionNotice.hide(), error => {
    doneLoading();
    // Nothing has been drawn yet when the specimen could not be read, so it can simply be asked for again.
    if (error.temporary) {
      connectionNotice.show('표본을 불러오지 못했어요.', openSpecimen);
      return;
    }
    connectionNotice.hide();
    get('unknown-specimen').hidden = false;
  });
}
openSpecimen();

// The cutout in its habitat, or alone. The choice holds for the next specimen as well.
const backdropToggle = get('stage-backdrop');
function setBackdrop(backdrop) {
  get('detail-stage').dataset.backdrop = backdrop;
  backdropToggle.title = backdrop === 'plain' ? '배경 보이기' : '배경 없애기';
  backdropToggle.setAttribute('aria-label', backdropToggle.title);
}
backdropToggle.addEventListener('click', () => {
  const backdrop = get('detail-stage').dataset.backdrop === 'plain' ? 'scene' : 'plain';
  setBackdrop(backdrop);
  try { localStorage.setItem(backdropKey, backdrop); } catch { /* Storage may be turned off. */ }
});
try {
  if (localStorage.getItem(backdropKey) === 'plain') setBackdrop('plain');
} catch { /* As above. */ }

function doneLoading() {
  get('specimen-loading')?.remove();
}

async function showSpecimen() {
  const legacy = key === 'sanguineus' && from === 'marine' && params.get('variant') === 'registered';
  const id = params.get('id') ?? (legacy ? 'legacy-marine' : null);
  let stock;
  let record;
  if (isViewer) {
    const shared = await readViewer(viewerToken);
    if (id && Object.hasOwn(tankNames, from)) record = shared.stock[from].find(item => item.revision === id);
  } else if (id && Object.hasOwn(tankNames, from)) {
    stock = isCatalogPreview ? previewStock() : await readStock();
    record = stock[from].find(item => item.id === id);
  }
  const species = record?.species ?? key;
  const entry = !isViewer && Object.hasOwn(speciesCatalog, species) ? speciesCatalog[species] : null;
  const details = record?.details;
  if ((id && !record) || (!entry && !details)) {
    doneLoading();
    get('unknown-specimen').hidden = false;
    return;
  }

  const scientific = details?.scientific ?? entry?.scientific ?? '';
  const localName = details?.name ?? entry?.name ?? '';
  const name = localName || scientific;
  const water = record ? from : entry.water;
  const traits = details?.traits ?? entry?.traits ?? [];
  const taxonomy = details?.taxonomy ?? (entry ? speciesTaxonomy(entry) : []);
  const gallery = record?.gallery ?? [details?.detailPhoto, record?.photo].filter(Boolean);

  document.title = name + ' 상세 · 아쿠아덱스 (Aquadex)';
  get('species-name').textContent = name;
  get('species-name').classList.toggle('scientific-title', !localName);
  get('scientific-name').textContent = localName ? scientific : '';
  get('scientific-name').hidden = !record && (!scientific || !localName);
  get('specimen-display').toggleAttribute('data-registered', Boolean(record));
  const sprite = get('specimen-dots');
  sprite.src = record?.sprite ?? ('assets/specimens/' + species + '.png');
  const photoMode = ['photo', 'outline', 'illustration'].includes(record?.spriteMode);
  sprite.toggleAttribute('data-sprite-photo', photoMode);
  sprite.alt = name + (photoMode ? ' 표본 이미지' : ' 도트 표본');

  for (const id of ['specimen-water', 'edit-water']) {
    const label = get(id);
    const dot = document.createElement('span');
    dot.className = 'water-dot';
    dot.setAttribute('aria-hidden', 'true');
    label.dataset.water = water;
    label.append(tankNames[water], dot);
  }
  get('detail-stage').dataset.water = water;
  get('edit-stage').dataset.water = water;
  const editable = Boolean(record) && !isViewer && !isCatalogPreview;
  get('identity-section').hidden = !editable && !traits.length;
  for (const trait of traits.length || !editable ? traits : ['—']) {
    const point = document.createElement('li');
    point.textContent = trait;
    get('identity-points').append(point);
  }
  const activity = { night: '야행성', day: '주행성' }[details?.activity];
  get('activity-section').hidden = !editable && !activity;
  get('specimen-activity').textContent = activity ?? '—';
  get('taxonomy-section').hidden = !editable && !taxonomy.length;
  get('specimen-empty-taxonomy').hidden = taxonomy.length > 0;
  renderTaxonomy(get('species-taxonomy'), taxonomy, false, { name: localName, scientific });
  const referencePhoto = !editable && entry?.specimenPhoto;
  get('photo-section').hidden = !editable && !gallery.length && !referencePhoto;
  get('specimen-empty-photos').hidden = gallery.length > 0 || Boolean(referencePhoto);
  const album = get('registered-gallery');
  for (const [index, url] of gallery.entries()) {
    album.append(photoButton(url, name, index));
  }
  if (referencePhoto) {
    const thumbnail = photoButton(referencePhoto.url, name, 0, referencePhoto.alt);
    thumbnail.classList.add('reference-thumb');
    album.append(thumbnail);
    const source = get('specimen-photo-source');
    source.href = referencePhoto.source;
    source.textContent = referencePhoto.credit;
    if (referencePhoto.license) {
      const license = get('specimen-photo-license');
      license.href = referencePhoto.license;
      license.textContent = referencePhoto.licenseLabel;
      license.hidden = false;
    }
    get('specimen-photo-credit').hidden = false;
  }

  if (entry) {
    get('species-habitat').textContent = entry.habitat;
    get('reference-photo').href = entry.photo;
    const source = get('reference-record');
    source.href = entry.record;
    source.textContent = entry.recordLabel ?? 'MBRIS 분류·형태 기록';
    get('habitat-section').hidden = false;
    get('reference-section').hidden = false;
  }
  if (editable) {
    setupRecord(record, { name: localName, scientific, taxonomy, traits, activity: details?.activity ?? '' }, gallery, stock);
  }
  doneLoading();
  get('specimen-record').hidden = false;
  if (isViewer && record.photoCount) {
    get('photo-section').hidden = false;
    // A grey frame holds each photo's place, and the photo takes it as soon as it arrives.
    const frames = Array.from({ length: record.photoCount }, () => {
      const frame = document.createElement('span');
      frame.className = 'specimen-thumb skeleton';
      frame.setAttribute('aria-hidden', 'true');
      return frame;
    });
    get('specimen-empty-photos').hidden = true;
    album.append(...frames);
    const photos = await Promise.allSettled(frames.map(async (frame, index) => {
      const photo = await readViewerPhoto(viewerToken, record.revision, index);
      frame.replaceWith(photoButton(URL.createObjectURL(photo), name, index));
    }));
    for (const frame of frames) frame.remove();
    get('specimen-empty-photos').hidden = photos.some(photo => photo.status === 'fulfilled');
    feedback.textContent = photos.some(photo => photo.status === 'rejected') ? '일부 표본 사진을 불러오지 못했어요.' : '';
  }
  if (editable && params.get('edit') === '1') {
    const clean = new URL(location.href);
    clean.searchParams.delete('edit');
    history.replaceState(null, '', clean);
    get('edit-specimen').click();
  }
}

function parseTaxon(raw) {
  const explicit = rankPrefix.exec(raw);
  const value = raw.slice(explicit?.[0].length ?? 0).trim();
  const match = /^([^A-Za-z]+?)\s*(?:\(\s*([A-Za-z].*)\)|\s+([A-Za-z].*))$/.exec(value);
  const local = match ? match[1] : /^[A-Za-z]/.test(value) ? '' : value;
  const scientific = match ? (match[2] || match[3]) : local ? commonTaxa.get(local) ?? '' : value;
  const localForRank = local || [...commonTaxa].find(([, name]) => name.toLowerCase() === scientific.toLowerCase())?.[0] || '';
  const scientificRank = scientificRanks.find(([pattern]) => pattern.test(scientific))?.[1];
  const suffixRank = rankSuffixes.find(item => localForRank.endsWith(item));
  const rank = explicit?.[1] ?? suffixRank ?? scientificRank;
  return { raw, rank, local, scientific };
}

function renderTaxonomy(container, values, editing, species) {
  const slots = ranks.map(rank => ({ rank }));
  const extras = [];
  for (const raw of values) {
    const taxon = parseTaxon(raw);
    const index = slots.findIndex(slot => slot.rank === taxon.rank);
    if (index >= 0 && !slots[index].raw) slots[index] = taxon;
    else extras.push(taxon);
  }
  if (!editing && values.length) {
    const primaryRank = parseTaxon(species.scientific).rank === '아종' ? '아종' : '종';
    const primary = slots.find(taxon => taxon.rank === primaryRank);
    primary.local ||= species.name;
    primary.scientific ||= species.scientific;
  }

  const taxa = [...slots, ...extras];
  const firstColumnSize = Math.ceil(ranks.length / 2);
  container.replaceChildren();
  for (const [index, taxon] of taxa.entries()) {
    if (!editing && !taxon.local && !taxon.scientific) continue;
    const row = document.createElement(editing ? 'div' : 'li');
    const italic = italicRanks.has(taxon.rank);
    row.className = 'taxonomy-row';
    row.dataset.column = index < firstColumnSize ? 'a' : 'b';
    row.dataset.rank = taxon.rank ?? '';
    const rank = document.createElement('span');
    rank.textContent = taxon.rank ?? '분류';
    row.append(rank);
    if (editing) {
      for (const [field, title] of [['local', '국명'], ['scientific', '학명']]) {
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 120;
        input.className = 'taxon-' + field;
        input.spellcheck = field === 'local';
        input.value = taxon[field] ?? '';
        input.defaultValue = input.value;
        input.setAttribute('aria-label', rank.textContent + ' ' + title);
        row.append(input);
      }
      row.classList.toggle('taxonomy-italic', italic);
      row.dataset.original = taxon.raw ?? '';
    } else {
      const local = document.createElement('span');
      const scientific = document.createElement(italic ? 'i' : 'span');
      scientific.className = 'taxon-scientific';
      local.textContent = taxon.local ?? '';
      const latin = taxon.scientific ?? '';
      const words = latin.split(' ');
      scientific.textContent = ['종', '아종'].includes(taxon.rank) && words.length > 1 && words.every(word => /^[A-Za-z-]+$/.test(word))
        ? words.map((word, index) => index < words.length - 1 ? word[0] + '.' : word).join(' ')
        : latin;
      if (scientific.textContent !== latin) scientific.title = latin;
      row.append(local, scientific);
    }
    container.append(row);
  }
}

function readTaxonomy() {
  return Array.from(get('edit-taxonomy').children, row => {
    const [local, scientific] = row.querySelectorAll('input');
    if (local.value === local.defaultValue && scientific.value === scientific.defaultValue) return row.dataset.original;
    const values = [local.value.trim(), scientific.value.trim()].filter(Boolean);
    if (!values.length) return '';
    return (row.dataset.rank ? row.dataset.rank + ': ' : '') + values.join(' ');
  }).filter(Boolean);
}

// Shows the frame as a skeleton until the image has come in (or failed to).
function whileLoading(image, frame) {
  frame.classList.add('skeleton');
  const settle = () => frame.classList.remove('skeleton');
  image.addEventListener('load', settle, { once: true });
  image.addEventListener('error', settle, { once: true });
}

{
  const enlarged = get('large-photo');
  const settle = () => enlarged.classList.remove('skeleton');
  enlarged.addEventListener('load', settle);
  enlarged.addEventListener('error', settle);
}

function photoButton(url, name, index, description) {
  const button = document.createElement('button');
  const img = document.createElement('img');
  button.type = 'button';
  button.className = 'specimen-thumb';
  button.setAttribute('aria-label', '표본 사진 ' + (index + 1) + ' 크게 보기');
  whileLoading(img, button);
  img.src = url;
  img.alt = description ?? (name + ' 표본 사진 ' + (index + 1));
  button.append(img);
  button.addEventListener('click', () => {
    const enlarged = get('large-photo');
    if (enlarged.getAttribute('src') !== url) enlarged.classList.add('skeleton');
    enlarged.src = url;
    enlarged.alt = img.alt;
    get('photo-dialog').showModal();
  });
  return button;
}

async function loadImage(source, maxEdge) {
  if (!source) throw new Error('사진을 찾을 수 없어요.');
  const response = await fetch(source);
  if (!response.ok) throw new Error('사진을 불러올 수 없어요.');
  return readPhoto(await response.blob(), maxEdge);
}

async function prepareCutout(photo, required) {
  const byColour = mask => {
    try {
      const threshold = mask.preserveAlpha ? 1 : 97;
      return renderSprite(photo, mask.confidence, { ...mask, threshold, pixels: 0 });
    } catch {
      // A backdrop mask can fail when the subject blends into the background.
    }
  };
  const plain = findPhotoCutout(photo);
  // A photo that already carries transparency, or a cutout nobody is waiting on, does not need the model.
  if (!required || plain?.preserveAlpha) return plain && byColour(plain);
  // The model tells the specimen from shadows and props that a plain backdrop still holds. On a dark
  // backdrop the colour mask also shows it where the backdrop comes through between legs.
  const dark = plain && findPhotoCutout(photo, { darkOnly: true });
  try {
    const matte = await segmentPhoto(photo, dark?.confidence);
    return renderSprite(photo, matte.confidence, { ...matte, threshold: 128, pixels: 0, isolate: true, softEdges: true });
  } catch (error) {
    const cutout = plain && byColour(plain);
    if (cutout) return cutout;
    throw error;
  }
}

function setupRecord(record, details, gallery, stock) {
  const form = get('specimen-editor');
  const fields = form.elements;
  const toggle = get('edit-specimen');
  const remove = get('remove-specimen');
  const save = get('save-specimen');
  const cancel = get('cancel-specimen-edit');
  const rebuild = get('rebuild-sprite');
  const recut = get('recut-sprite');
  const resolution = get('edit-dot-resolution');
  const dotSizes = Array.from(resolution.options, option => Number(option.value)).filter(size => size > 0);
  const editorSprite = get('edit-sprite');
  const editorSize = get('editor-size');
  const stage = get('edit-stage');
  const photoInput = get('edit-photo-file');
  const photos = get('editable-gallery');
  const editNotice = get('edit-status');
  const imageNotice = get('edit-image-status');
  const specimenLabel = details.name || details.scientific;
  const originalGallery = gallery.map((url, index) => ({ url, index }));
  let replacement;
  let replacementCutout;
  let preparedPhoto;
  let rotation;
  let draftGallery;
  let draftSize;
  let draftResolution;
  let busy = false;

  toggle.hidden = remove.hidden = false;
  if (!details.name && details.scientific) {
    form.dataset.scientificTitle = '';
    fields.name.before(fields.scientific);
  }

  function announce(message = '', target = editNotice) {
    target.textContent = message;
  }

  function setBusy(value) {
    busy = save.disabled = remove.disabled = cancel.disabled = value;
    form.toggleAttribute('inert', value);
    syncDotControls();
  }

  function syncDotControls() {
    const hasPhoto = Boolean(record.cutout || record.photo || draftGallery?.length);
    resolution.disabled = rebuild.disabled = busy || !hasPhoto;
    recut.disabled = busy || !(record.photo || draftGallery?.length);
    get('dot-photo-needed').hidden = hasPhoto;
  }

  function setSpriteExtent(stage, value) {
    stage.style.setProperty('--sprite-extent', (39 + value * .39) + '%');
  }

  function renderEditorSize(value) {
    editorSize.querySelector('output').value = value + '%';
    setSpriteExtent(stage, value);
    for (const button of editorSize.querySelectorAll('button')) {
      button.disabled = value === normalizeDisplaySize(value + Number(button.dataset.sizeStep));
    }
  }
  setSpriteExtent(get('detail-stage'), normalizeDisplaySize(record.displaySize));

  function resetDraftPhotos() {
    for (const photo of draftGallery ?? []) {
      if (photo.file) URL.revokeObjectURL(photo.url);
    }
    draftGallery = [...originalGallery];
  }

  function renderEditorGallery() {
    photos.replaceChildren();
    for (const [index, photo] of draftGallery.entries()) {
      const item = document.createElement('div');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'photo-remove';
      button.textContent = '×';
      button.setAttribute('aria-label', '표본 사진 ' + (index + 1) + ' 빼기');
      button.addEventListener('click', () => {
        const [removed] = draftGallery.splice(index, 1);
        if (removed.file) URL.revokeObjectURL(removed.url);
        renderEditorGallery();
        (photos.children[Math.min(index, photos.children.length - 1)]?.querySelector('button') ?? photos.lastElementChild)?.focus();
      });
      item.className = 'editable-thumb';
      item.append(photoButton(photo.url, specimenLabel, index), button);
      photos.append(item);
    }
    if (draftGallery.length < galleryLimit) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'photo-add';
      add.textContent = '+';
      add.setAttribute('aria-label', '표본 사진 추가');
      add.addEventListener('click', () => photoInput.click());
      photos.append(add);
    }
    syncDotControls();
  }

  function showEditor(editing) {
    const display = get('specimen-display');
    if (editing) {
      const namesHeight = display.querySelector('.specimen-names').getBoundingClientRect().height;
      form.querySelector('.specimen-names').style.minHeight = namesHeight + 'px';
    }
    form.hidden = !editing;
    display.hidden = editing;
    home.hidden = editing;
    catalogLink.hidden = editing;
    announce('', feedback);
    if (editing) {
      fields.name.value = details.name;
      fields.scientific.value = details.scientific;
      fields.traits.value = details.traits.join('\n');
      // One by one: given an empty value, the group as a whole would leave the choice as it was.
      for (const option of fields.activity) option.checked = option.value === details.activity;
      fields.name.setCustomValidity('');
      draftSize = normalizeDisplaySize(record.displaySize);
      replacement = undefined;
      replacementCutout = preparedPhoto = undefined;
      rotation = 0;
      editorSprite.src = record.sprite;
      const photoMode = ['photo', 'outline', 'illustration'].includes(record.spriteMode);
      editorSprite.toggleAttribute('data-sprite-photo', photoMode);
      editorSprite.alt = photoMode ? '편집 중인 개체 이미지' : '편집 중인 도트';
      const currentSprite = get('specimen-dots');
      const edge = Math.max(currentSprite.naturalWidth, currentSprite.naturalHeight) || 160;
      if (['outline', 'illustration'].includes(record.spriteMode)) draftResolution = record.spriteMode;
      else if (record.spriteMode === 'photo') draftResolution = '0';
      else draftResolution = String(dotSizes.reduce((closest, size) =>
        Math.abs(size - edge) < Math.abs(closest - edge) ? size : closest));
      resolution.value = draftResolution;
      resetDraftPhotos();
      renderEditorGallery();
      renderEditorSize(draftSize);
      renderTaxonomy(get('edit-taxonomy'), details.taxonomy, true);
      announce();
      announce('', imageNotice);
      form.querySelector('.specimen-facts').scrollTop = 0;
      form.querySelector('.specimen-heading input').focus({ preventScroll: true });
    } else {
      resetDraftPhotos();
      toggle.focus({ preventScroll: true });
    }
  }

  toggle.addEventListener('click', () => showEditor(true));
  cancel.addEventListener('click', () => { if (!busy) showEditor(false); });
  form.addEventListener('input', ({ target }) => {
    if (target === fields.name || target === fields.scientific) fields.name.setCustomValidity('');
  });

  photoInput.addEventListener('change', () => {
    const files = [...photoInput.files];
    photoInput.value = '';
    const room = galleryLimit - draftGallery.length;
    for (const file of files.slice(0, room)) {
      draftGallery.push({ file, url: URL.createObjectURL(file) });
    }
    renderEditorGallery();
    announce(files.length > room ? '표본 사진은 최대 3장까지 저장할 수 있어요.' : '');
  });

  get('refill-taxonomy').addEventListener('click', () => {
    const normalize = value => value.trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
    const scientific = normalize(fields.scientific.value);
    if (!scientific) {
      announce('학명을 먼저 입력해 주세요.');
      fields.scientific.focus();
      return;
    }
    const match = Object.values(stock).flat().find(item =>
      item.details?.taxonomy.length && normalize(item.details.scientific) === scientific);
    const catalog = Object.values(speciesCatalog).find(entry => normalize(entry.scientific) === scientific);
    const matchingTaxonomy = match?.details.taxonomy ?? (catalog ? speciesTaxonomy(catalog) : []);
    if (!matchingTaxonomy.length) {
      announce('등록 기록과 표본 도감에 일치하는 학명이 없어요. 분류를 직접 입력할 수 있어요.');
      return;
    }
    renderTaxonomy(get('edit-taxonomy'), matchingTaxonomy, true);
    announce('일치하는 학명의 분류를 채웠어요.');
  });

  editorSize.addEventListener('click', event => {
    const step = event.target.closest('[data-size-step]');
    if (!step) return;
    draftSize = normalizeDisplaySize(draftSize + Number(step.dataset.sizeStep));
    renderEditorSize(draftSize);
  });

  get('editor-rotation').addEventListener('click', async event => {
    const button = event.target.closest('[data-rotate]');
    if (busy || !button) return;
    const nextRotation = (rotation + Number(button.dataset.rotate) + 360) % 360;
    const source = replacement ?? record.sprite;
    const image = new Image();
    image.src = source;
    setBusy(true);
    try {
      await image.decode();
      editorSprite.src = nextRotation ? rotateSprite(image, nextRotation) : source;
      rotation = nextRotation;
    } catch {
      announce('개체 이미지를 회전하지 못했어요.');
    } finally {
      setBusy(false);
      button.focus({ preventScroll: true });
    }
  });

  remove.addEventListener('click', async () => {
    if (!window.confirm('이 개체와 등록한 사진을 삭제할까요?')) return;
    setBusy(true);
    try {
      await removeSpecimen(record);
      if (params.get('return') === 'catalog') returnToCatalogPlace(specimenId);
      location.assign(afterRemoval);
    } catch (error) {
      announce(error.message || '개체를 삭제하지 못했어요.', form.hidden ? feedback : editNotice);
      setBusy(false);
    }
  });

  async function rebuildSprite(event) {
    const original = record.photo || draftGallery?.[0]?.url;
    const source = record.cutout || original;
    const control = event.currentTarget;
    // Cutting the background out again starts over from the photo, not from the cutout saved with the specimen.
    const again = control === recut;
    if (busy || !source || (again && !original)) return;
    const selected = resolution.value;
    const outline = selected === 'outline';
    const illustration = selected === 'illustration';
    const photoMode = outline || illustration || selected === '0';
    setBusy(true);
    announce(photoMode || again ? '사진의 배경을 분리하는 중입니다.' : '사진에서 도트를 만드는 중입니다.', imageNotice);
    const stage = editorSprite.closest('.edit-stage-image');
    markBusy(stage, photoMode || again ? '배경을 분리하는 중' : '도트를 만드는 중');
    try {
      await nextPaint();
      if (again) {
        const photo = await loadImage(original);
        preparedPhoto = { source, photo, cutout: await prepareCutout(photo, true), whole: true };
      } else if (preparedPhoto?.source !== source || (photoMode && !preparedPhoto.whole)) {
        // Stored cutouts may include a transparent pixel on each side of a 960 px photo.
        const stored = record.cutout ? await loadImage(record.cutout, 962).catch(() => null) : null;
        const photo = stored ?? await loadImage(original);
        const cutout = stored ?? await prepareCutout(photo, photoMode);
        // A cutout made for dots was cut by colour alone. It will do for dots; shown as it is, or drawn
        // over, it is cut again with the model.
        preparedPhoto = { source, photo, cutout, stored, whole: photoMode || Boolean(stored) };
      }
      const { photo, cutout, stored } = preparedPhoto;
      let image;
      if (outline) image = pixelateOutline(cutout);
      else if (illustration) image = illustrateCutout(cutout);
      else if (photoMode) image = cutout;
      else if (cutout) image = renderCutoutDots(cutout, Number(selected));
      else image = renderPixelPhoto(photo, Number(selected));
      const encoded = encodeSpriteImage(image);
      replacementCutout = cutout && !stored ? encodeSpriteImage(cutout, { exact: true }) : undefined;
      replacement = encoded;
      draftResolution = selected;
      rotation = 0;
      editorSprite.src = replacement;
      editorSprite.toggleAttribute('data-sprite-photo', photoMode);
      editorSprite.alt = photoMode ? '편집 중인 개체 이미지' : '편집 중인 도트';
      announce(cutout ? '새 이미지를 확인한 뒤 저장해 주세요.' : '배경을 포함해 도트를 만들었어요. 미리보기를 확인해 주세요.', imageNotice);
    } catch {
      resolution.value = draftResolution;
      announce(photoMode || again ? '배경을 분리하지 못했어요. 기존 개체 이미지를 유지했어요.' : '사진에서 개체 이미지를 만들지 못했어요.', imageNotice);
    } finally {
      markBusy(stage);
      setBusy(false);
      if (!control.disabled) control.focus({ preventScroll: true });
    }
  }

  rebuild.addEventListener('click', rebuildSprite);
  recut.addEventListener('click', rebuildSprite);
  resolution.addEventListener('change', rebuildSprite);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const name = fields.name.value.trim();
    const scientific = fields.scientific.value.trim();
    if (!name && !scientific) {
      fields.name.setCustomValidity('국명과 학명 중 하나를 입력해 주세요.');
      fields.name.reportValidity();
      return;
    }
    const taxonomy = readTaxonomy();
    const traits = fields.traits.value.split('\n').map(value => value.trim()).filter(Boolean);
    const headDirection = rotation ? 'none' : record.headDirection;
    const sprite = rotation ? editorSprite.getAttribute('src') : replacement;
    const displaySize = draftSize;
    setBusy(true);
    announce('변경 사항을 저장하는 중입니다.');
    try {
      const gallery = [];
      for (const photo of draftGallery) {
        gallery.push(photo.file ? await encodePhoto(await readPhoto(photo.file, 1600), .9) : photo.index);
      }
      await updatePhotoSpecimen(record, {
        name, scientific, taxonomy, traits, activity: fields.activity.value, headDirection, displaySize, gallery,
        spriteMode: replacement ? (['outline', 'illustration'].includes(draftResolution) ? draftResolution : draftResolution === '0' ? 'photo' : 'pixel') : undefined,
        cutout: replacementCutout,
      }, sprite);
      location.reload();
    } catch (error) {
      announce(error.message || '변경 사항을 저장하지 못했어요.');
      setBusy(false);
    }
  });
}
