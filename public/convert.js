import { encodeSprite, encodeSpriteImage, findPhotoCutout, illustrateCutout, pixelateOutline, subjectPixels, renderSprite, renderPixelPhoto, readPhoto, rotateSprite } from './sprite-renderer.js?v=4be6cc5c2933';
import { encodePhoto, savePhotoSpecimen } from './specimen-storage.js?v=463265587d9d';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=8fa279daabf8';
import { normalizeDisplaySize } from './display-size.js?v=9fdd7c8b0b82';
import { markBusy } from './stage-busy.js?v=c246cfde5515';
import { segmentPhoto } from './segment-photo.js?v=13fc8423beb8';

const uploader = document.getElementById('specimen-photo');
const drop = document.getElementById('photo-drop');
const original = document.getElementById('original');
const sprite = document.getElementById('sprite');
const spriteTitle = document.getElementById('sprite-title');
const status = document.getElementById('converter-status');
const pixelSize = document.getElementById('pixel-size');
const strength = document.getElementById('edge-strength');
const place = document.getElementById('place-specimen');
const next = document.getElementById('continue-registration');
const download = document.getElementById('download-sprite');
const previous = document.getElementById('return-to-photo');
const photoStep = document.getElementById('photo-step');
const stepPhoto = document.getElementById('step-photo');
const stepInformation = document.getElementById('step-information');
const tankPicker = document.getElementById('target-tank');
const registration = document.getElementById('registration');
const registrationFields = document.getElementById('registration-fields');
const registrationStatus = document.getElementById('registration-status');
const registrationPreview = document.getElementById('registration-preview');
const registrationDot = document.getElementById('registration-dot');
const previewControls = document.getElementById('registration-preview-controls');
const sizeValue = document.getElementById('registration-size');
const sizeButtons = [...previewControls.querySelectorAll('[data-size-step]')];
const rotationButtons = [...previewControls.querySelectorAll('[data-rotate]')];
const detailInput = document.getElementById('detail-photo');
const fields = registration.elements;
const nameFields = [fields.name, fields.scientific];
let saving = false;
const editor = document.getElementById('editor-options');
const tools = document.getElementById('manual-tools');
const cutoutToggle = document.getElementById('toggle-cutout');
const sourceStage = document.getElementById('photo-drop');
const spriteStage = document.querySelector('.sprite-stage');
const cutoutControls = document.getElementById('cutout-controls');
const brushes = [...tools.querySelectorAll('[data-brush]')];
const originalContext = original.getContext('2d', { willReadFrequently: true });
const resultContext = sprite.getContext('2d');
let serial = 0;
let active = null;
let rotation = 0;
let displaySize = normalizeDisplaySize();
let pendingPhoto = null;
let frame = 0;
let brush = 0;
let pointer = null;

function setStatus(text, error = false) {
  status.textContent = text;
  status.toggleAttribute('data-error', error);
}

function setBrush(value) {
  brush = value;
  pointer = null;
  original.toggleAttribute('data-brush', Boolean(brush));
  for (const button of brushes) button.setAttribute('aria-pressed', String(Number(button.dataset.brush) === brush));
  renderOriginal();
}

function renderOriginal() {
  if (!pendingPhoto) return;
  originalContext.putImageData(pendingPhoto, 0, 0);
  if (!brush || !active?.useCutout) return;
  const { photo, confidence, overrides, isolate, softEdges } = active;
  const cutout = subjectPixels(confidence, { overrides, threshold: threshold(), width: photo.width, isolate, softEdges });
  const overlay = originalContext.createImageData(photo.width, photo.height);
  for (let i = 0; i < cutout.length; i++) {
    if (cutout[i]) continue;
    const offset = i * 4;
    overlay.data[offset] = 14;
    overlay.data[offset + 1] = 115;
    overlay.data[offset + 2] = 146;
    overlay.data[offset + 3] = 115;
  }
  active.overlay.getContext('2d').putImageData(overlay, 0, 0);
  originalContext.drawImage(active.overlay, 0, 0);
}

function threshold() {
  const change = Math.round((Number(strength.value) - Number(strength.defaultValue)) * 2.55);
  if (active?.preserveAlpha) return Math.max(1, change);
  // The model's matte is already an opacity, so the slider starts at its midpoint.
  if (active?.softEdges) return 128 + change;
  return Math.round(Number(strength.value) * 2.55);
}

function renderCutout(pixels) {
  const { photo, confidence, overrides, isolate, preserveDetails, matte, softEdges, colours } = active;
  return renderSprite(photo, confidence, {
    threshold: threshold(), overrides, isolate, preserveDetails, matte, softEdges, colours, pixels,
  });
}

function syncCutoutControls() {
  const enabled = Boolean(active?.useCutout);
  cutoutToggle.setAttribute('aria-pressed', String(enabled));
  cutoutToggle.textContent = enabled ? '원래 배경 사용' : '배경 제거';
  cutoutToggle.disabled = Boolean(active?.removingBackground);
  cutoutControls.hidden = !enabled;
  if (!enabled && brush) setBrush(0);
}

function enableCutout(specimen, cutout) {
  Object.assign(specimen, cutout);
  specimen.overrides = new Uint8Array(cutout.confidence.length);
  specimen.overlay = new OffscreenCanvas(specimen.photo.width, specimen.photo.height);
  specimen.useCutout = true;
}

// 테두리만과 일러스트는 배경을 제거한 개체에서만 만들 수 있습니다.
function needsCutout() {
  return ['outline', 'illustration'].includes(pixelSize.value);
}

// The preview says so while the background is cut out, and, more quietly, while its edges are redrawn.
function syncBusy() {
  if (active?.removingBackground) markBusy(spriteStage, '배경을 분리하는 중');
  else if (active?.refining) markBusy(spriteStage, '가장자리를 다듬는 중', { quiet: true });
  else markBusy(spriteStage);
}

function updatePreview() {
  frame = 0;
  if (!active) return;
  syncBusy();
  const outline = pixelSize.value === 'outline';
  const illustration = pixelSize.value === 'illustration';
  const traced = outline || illustration;
  const pixels = traced ? 0 : Number(pixelSize.value);
  const placeholder = document.getElementById('sprite-empty');
  let dots;
  let message = '';
  if (active.useCutout) {
    try {
      dots = renderCutout(pixels);
    } catch {
      if (!traced) {
        active.useCutout = false;
        syncCutoutControls();
        message = '배경을 분리하기 어려워 원래 배경을 표시했어요.';
      }
    }
  }
  spriteTitle.textContent = illustration ? '일러스트' : outline ? '테두리만 픽셀화' : pixels === 0 ? '등록 미리보기' : '변환된 도트';
  renderOriginal();
  if (traced && !dots) {
    sprite.hidden = true;
    placeholder.hidden = false;
    place.disabled = next.disabled = download.disabled = true;
    setStatus(active.removingBackground ? '배경을 분리하는 중입니다.' : '테두리를 찾기 어려워요. 배경을 제거하거나 윤곽을 보정해 주세요.', !active.removingBackground);
    return;
  }
  if (outline) dots = pixelateOutline(dots);
  else if (illustration) dots = illustrateCutout(dots);

  dots ??= renderPixelPhoto(active.photo, pixels);
  sprite.setAttribute('aria-label', illustration ? '일러스트로 바꾼 이미지' : outline ? '테두리만 픽셀화한 이미지' : pixels === 0 ? '등록할 사진 미리보기' : '도트 미리보기');
  sprite.toggleAttribute('data-sprite-photo', pixels === 0);
  sprite.width = dots.width;
  sprite.height = dots.height;
  resultContext.putImageData(dots, 0, 0);
  sprite.hidden = false;
  placeholder.hidden = true;
  // The colour cutout shows meanwhile, but it is not what is kept: it leaves a see-through tail fan on
  // black in tatters, which the model's redrawing makes whole. So nothing is saved until that is done.
  place.disabled = next.disabled = download.disabled = saving || Boolean(active.removingBackground || active.refining);
  setStatus(message || (active.removingBackground ? '배경을 분리하는 중입니다.' : active.refining ? '가장자리를 다듬는 중입니다.' : ''));
}

// A dark backdrop separates cleanly by colour alone. Any other photo goes to the model, which tells the
// specimen from shadows and props that a plain backdrop still holds. If the model cannot run, a plain
// backdrop is still separated by colour.
async function modelCutout(photo) {
  try {
    return { ...await segmentPhoto(photo), isolate: true, softEdges: true };
  } catch (error) {
    const plain = findPhotoCutout(photo);
    if (plain) return plain;
    throw error;
  }
}

// A dark backdrop is cut by colour the moment the photo loads. The model then redraws that cutout with
// soft edges and clean colours along them; brush strokes made in the meantime carry over.
async function refineCutout(specimen) {
  specimen.refining = true;
  try {
    const refined = await segmentPhoto(specimen.photo, specimen.confidence);
    // The matte carries its own edge colours, so the colour cutout's fade toward black is dropped.
    Object.assign(specimen, refined, { softEdges: true, matte: undefined });
  } catch {
    // The colour cutout stays.
  } finally {
    specimen.refining = false;
    if (active === specimen) updatePreview();
  }
}

async function separateBackground(specimen) {
  if (!specimen || specimen.removingBackground) return;
  if (specimen.confidence) {
    specimen.useCutout = true;
    syncCutoutControls();
    updatePreview();
    return;
  }

  specimen.removingBackground = true;
  syncCutoutControls();
  updatePreview();
  let failed = false;
  try {
    const { photo } = specimen;
    const cutout = await modelCutout(photo);
    if (active !== specimen) return;
    enableCutout(specimen, cutout);
  } catch {
    failed = true;
  } finally {
    if (active === specimen) {
      specimen.removingBackground = false;
      syncCutoutControls();
      updatePreview();
      if (failed) setStatus('배경을 분리하지 못했어요. 다른 사진으로 다시 시도해 주세요.', true);
    }
  }
}

cutoutToggle.addEventListener('click', () => {
  if (!active?.useCutout) {
    separateBackground(active);
    return;
  }
  if (needsCutout()) pixelSize.value = '0';
  active.useCutout = false;
  syncCutoutControls();
  updatePreview();
});

function queuePreview() {
  if (!frame) frame = requestAnimationFrame(updatePreview);
}

async function convert(file) {
  if (!file || saving) return;
  const id = ++serial;
  active = null;
  pendingPhoto = null;
  rotation = 0;
  displaySize = normalizeDisplaySize();
  setBrush(0);
  syncCutoutControls();
  tools.open = false;
  place.disabled = next.disabled = download.disabled = true;
  editor.hidden = tools.hidden = true;
  original.hidden = sprite.hidden = true;
  document.getElementById('photo-empty').hidden = false;
  document.getElementById('sprite-empty').hidden = false;
  setStatus('사진을 읽는 중입니다.');
  markBusy(sourceStage, '사진을 읽는 중');
  markBusy(spriteStage, '사진을 읽는 중');
  try {
    const photo = await readPhoto(file);
    if (id !== serial) return;
    markBusy(sourceStage);
    pendingPhoto = photo;
    original.width = photo.width;
    original.height = photo.height;
    original.hidden = false;
    document.getElementById('photo-empty').hidden = true;
    active = { photo, useCutout: false };
    strength.value = '38';
    const cutout = findPhotoCutout(photo, { darkOnly: true });
    if (cutout) enableCutout(active, cutout);
    if (cutout && !cutout.preserveAlpha) refineCutout(active);
    syncCutoutControls();
    editor.hidden = tools.hidden = false;
    // Every photo starts with its background removed; one on a dark backdrop already is.
    if (active.useCutout) updatePreview();
    else separateBackground(active);
  } catch (error) {
    if (id !== serial) return;
    markBusy(sourceStage);
    markBusy(spriteStage);
    setStatus(error.message || '사진 변환 중 문제가 생겼습니다.', true);
  }
}

function markBrush(event, previous) {
  const bounds = original.getBoundingClientRect();
  const x = Math.round((event.clientX - bounds.left) * active.photo.width / bounds.width);
  const y = Math.round((event.clientY - bounds.top) * active.photo.height / bounds.height);
  const radius = Math.max(4, Math.round(Math.max(active.photo.width, active.photo.height) * .015));
  const { width, height } = active.photo;
  const start = previous ?? { x, y };
  const steps = Math.max(1, Math.ceil(Math.hypot(x - start.x, y - start.y) / (radius / 2)));
  for (let step = 0; step <= steps; step++) {
    const cx = Math.round(start.x + (x - start.x) * step / steps);
    const cy = Math.round(start.y + (y - start.y) * step / steps);
    for (let dy = -radius; dy <= radius; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= height) continue;
      const extent = Math.floor(Math.sqrt(radius * radius - dy * dy));
      const begin = Math.max(0, cx - extent);
      const end = Math.min(width - 1, cx + extent);
      if (begin <= end) active.overrides.fill(brush, py * width + begin, py * width + end + 1);
    }
  }
  queuePreview();
  return { x, y };
}

function takeUpload() {
  const file = uploader.files[0];
  uploader.value = '';
  convert(file);
}

uploader.addEventListener('change', takeUpload);
// On a slow connection a photo can be chosen before this script is here to hear of it.
if (uploader.files.length) takeUpload();

for (const type of ['dragenter', 'dragover']) {
  drop.addEventListener(type, event => {
    event.preventDefault();
    drop.dataset.dragging = '';
  });
}
drop.addEventListener('dragleave', event => {
  if (!event.relatedTarget || !drop.contains(event.relatedTarget)) delete drop.dataset.dragging;
});
drop.addEventListener('drop', event => {
  event.preventDefault();
  delete drop.dataset.dragging;
  convert(event.dataTransfer.files[0]);
});

pixelSize.addEventListener('change', () => {
  if (needsCutout() && !active?.useCutout) separateBackground(active);
  else queuePreview();
});
strength.addEventListener('input', queuePreview);
for (const button of brushes) {
  button.addEventListener('click', () => {
    const mode = Number(button.dataset.brush);
    setBrush(brush === mode ? 0 : mode);
  });
}
document.getElementById('reset-brush').addEventListener('click', () => {
  active.overrides.fill(0);
  queuePreview();
});
tools.addEventListener('toggle', () => {
  if (!tools.open) setBrush(0);
});
original.addEventListener('pointerdown', event => {
  if (!brush || !active || pointer) return;
  original.setPointerCapture(event.pointerId);
  pointer = { id: event.pointerId, last: markBrush(event) };
});
original.addEventListener('pointermove', event => {
  if (pointer?.id === event.pointerId) pointer.last = markBrush(event, pointer.last);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  original.addEventListener(type, event => {
    if (pointer?.id === event.pointerId) pointer = null;
  });
}

function setRegistrationStatus(text = '', error = false) {
  registrationStatus.textContent = text;
  registrationStatus.toggleAttribute('data-error', error);
}

function selectTank(tank) {
  tankPicker.value = tank;
  const waterName = tankNames[tank] + ' 수조';
  const label = document.getElementById('selected-tank');
  const indicator = document.createElement('span');
  indicator.className = 'water-dot';
  indicator.setAttribute('aria-hidden', 'true');
  label.dataset.water = tank;
  label.replaceChildren(indicator, waterName);
  sprite.parentElement.dataset.water = tank;
  registrationPreview.dataset.water = tank;
  place.textContent = waterName + '에 넣기';
  setRegistrationStatus();
}

tankPicker.addEventListener('change', () => {
  selectTank(tankPicker.value);
  const url = new URL(location.href);
  url.searchParams.delete('species');
  url.searchParams.set('water', tankPicker.value);
  history.replaceState(null, '', url);
});

function syncDetailMode() {
  const separate = fields.detailMode.value === 'separate';
  document.getElementById('detail-upload').hidden = !separate;
  detailInput.required = separate;
  detailInput.disabled = !separate;
}

registration.addEventListener('input', ({ target }) => {
  if (nameFields.includes(target)) fields.name.setCustomValidity('');
  if (target.name === 'detailMode') syncDetailMode();
  setRegistrationStatus();
});

const params = new URLSearchParams(location.search);
const requestedWater = params.get('water');
const legacySpecies = params.get('species');
const origin = params.get('from');
const originTank = params.get('tank');
const back = document.getElementById('registration-back');
if (origin === 'mine') {
  const destination = new URLSearchParams();
  const filter = params.get('filter');
  if (Object.hasOwn(tankNames, originTank)) destination.set('from', originTank);
  if (Object.hasOwn(tankNames, filter)) destination.set('filter', filter);
  if (params.get('back') === 'lab') destination.set('back', 'lab');
  back.href = destination.size ? 'mine.html?' + destination : 'mine.html';
  back.setAttribute('aria-label', '마이페이지로 돌아가기');
} else if (origin === 'lab') {
  back.href = Object.hasOwn(tankNames, originTank) ? 'lab.html?from=' + originTank : 'lab.html';
  back.setAttribute('aria-label', '표본 도감으로 돌아가기');
} else if (Object.hasOwn(tankNames, origin)) {
  back.href = './?tank=' + origin;
  back.setAttribute('aria-label', tankNames[origin] + ' 수조로 돌아가기');
}
const legacyWater = Object.hasOwn(speciesCatalog, legacySpecies) ? speciesCatalog[legacySpecies].water : null;
const destination = [requestedWater, legacyWater, origin, originTank].find(value => Object.hasOwn(tankNames, value));
selectTank(destination ?? 'freshwater');
syncDetailMode();

function showRegistrationSize() {
  sizeValue.value = displaySize + '%';
  registrationPreview.style.setProperty('--registration-scale', displaySize / 100);
  for (const button of sizeButtons) {
    button.disabled = normalizeDisplaySize(displaySize + Number(button.dataset.sizeStep)) === displaySize;
  }
}

function registrationSprite() {
  return rotation ? rotateSprite(sprite, rotation) : encodeSprite(sprite);
}

for (const button of sizeButtons) {
  button.addEventListener('click', () => {
    displaySize = normalizeDisplaySize(displaySize + Number(button.dataset.sizeStep));
    showRegistrationSize();
  });
}

for (const button of rotationButtons) {
  button.addEventListener('click', () => {
    rotation = (rotation + Number(button.dataset.rotate) + 360) % 360;
    registrationDot.src = registrationSprite();
  });
}

function showInformation(enabled) {
  photoStep.hidden = enabled;
  registration.hidden = !enabled;
  if (enabled) {
    registrationDot.toggleAttribute('data-sprite-photo', pixelSize.value === '0' || needsCutout());
    registrationDot.alt = '등록할 개체 이미지';
    registrationDot.src = registrationSprite();
    showRegistrationSize();
    stepPhoto.removeAttribute('aria-current');
    stepInformation.setAttribute('aria-current', 'step');
    document.getElementById('registration-title').focus();
  } else {
    stepInformation.removeAttribute('aria-current');
    stepPhoto.setAttribute('aria-current', 'step');
    document.getElementById('photo-step-title').focus();
    photoStep.scrollIntoView({ block: 'start' });
  }
}

function flushPreview() {
  if (frame) {
    cancelAnimationFrame(frame);
    updatePreview();
  }
}

download.addEventListener('click', () => {
  flushPreview();
  if (download.disabled) return;
  const link = document.createElement('a');
  link.download = pixelSize.value === 'illustration' ? 'aquadex-illustration.png' : pixelSize.value === 'outline' ? 'aquadex-outline.png' : pixelSize.value === '0' ? 'aquadex-photo.png' : 'aquadex-dot.png';
  link.href = sprite.toDataURL('image/png');
  document.body.append(link);
  link.click();
  link.remove();
});

next.addEventListener('click', () => {
  flushPreview();
  if (active && !next.disabled) showInformation(true);
});
previous.addEventListener('click', () => showInformation(false));

registration.addEventListener('submit', async event => {
  event.preventDefault();
  if (registration.hidden || !active || place.disabled || saving) return;
  const taxonomy = fields.taxonomy.value.split(/[>→\n]/).map(value => value.trim()).filter(Boolean);
  const traits = fields.traits.value.split('\n').map(value => value.trim()).filter(Boolean);
  const details = {
    name: fields.name.value.trim(),
    scientific: fields.scientific.value.trim(),
    taxonomy,
    traits,
    activity: fields.activity.value,
  };
  if (!details.name && !details.scientific) {
    fields.name.setCustomValidity('국명과 학명 중 하나를 입력해 주세요.');
    fields.name.reportValidity();
    return;
  }
  flushPreview();
  if (place.disabled) return;

  const useOriginal = fields.detailMode.value === 'original';
  const detailFile = detailInput.files[0];
  const selected = tankPicker.value;
  const dots = registrationSprite();
  const originalPhoto = active.photo;
  saving = true;
  place.disabled = previous.disabled = tankPicker.disabled = uploader.disabled = registrationFields.disabled = previewControls.disabled = true;
  setRegistrationStatus('개체를 저장하고 있습니다.');
  try {
    let detailPhoto;
    if (!useOriginal) {
      try {
        detailPhoto = await encodePhoto(await readPhoto(detailFile, 1600), .9);
      } catch (error) {
        setRegistrationStatus('상세 사진을 확인해 주세요. ' + (error.message || '파일을 읽지 못했습니다.'), true);
        return;
      }
    }
    let cutout;
    if (active.useCutout) {
      try {
        cutout = encodeSpriteImage(renderCutout(0), { exact: true });
      } catch (error) {
        if (needsCutout() || pixelSize.value === '0') throw error;
      }
    }
    // One id per photo: if a save fails after the server stored it, saving again does not add a copy.
    active.specimenId ??= crypto.randomUUID();
    let saved;
    try {
      saved = await savePhotoSpecimen(selected, dots, originalPhoto, {
        ...details, detailPhoto, useOriginal, displaySize,
        spriteMode: needsCutout() ? pixelSize.value : pixelSize.value === '0' ? 'photo' : undefined,
        cutout,
      }, active.specimenId);
    } catch (error) {
      // The photo, the image and the fields stay as they are, so the same save can be tried again.
      setRegistrationStatus(error.message || '개체를 저장하지 못했어요. 다시 시도해 주세요.', true);
      return;
    }
    window.location.replace('./?' + new URLSearchParams({ tank: saved.tank, added: saved.id }));
    return;
  } catch {
    setRegistrationStatus('개체 이미지를 만들지 못했어요. 다시 시도해 주세요.', true);
  } finally {
    if (registrationStatus.hasAttribute('data-error')) {
      saving = false;
      previous.disabled = tankPicker.disabled = uploader.disabled = registrationFields.disabled = previewControls.disabled = false;
      place.disabled = sprite.hidden;
    }
  }
});
