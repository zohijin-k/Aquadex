import { encodeSprite, findPhotoCutout, subjectPixels, renderSprite, renderPixelPhoto, readPhoto, rotateSprite } from './sprite-renderer.js?v=4b578b8dc3c1';
import { encodePhoto, savePhotoSpecimen } from './specimen-storage.js?v=16d6efbfb07c';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';
import { normalizeDisplaySize } from './display-size.js?v=3b5f6a53fcea';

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
let worker;
const requests = new Map();

function setStatus(text, error = false) {
  status.textContent = text;
  status.toggleAttribute('data-error', error);
}

function segment(photo, id) {
  if (!worker) {
    worker = new Worker(new URL('./segment-worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }) => {
      const request = requests.get(data.id);
      if (!request) return;
      requests.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data.alpha);
    });
    worker.addEventListener('error', () => {
      for (const request of requests.values()) request.reject(new Error('Worker load failed'));
      requests.clear();
      worker.terminate();
      worker = undefined;
    });
  }
  return new Promise((resolve, reject) => {
    requests.set(id, { resolve, reject });
    worker.postMessage({ id, photo });
  });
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
  const { photo, confidence, overrides, isolate } = active;
  const cutout = subjectPixels(confidence, overrides, threshold(), isolate ? photo.width : 0);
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
  return Math.round(Number(strength.value) * 2.55);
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

function updatePreview() {
  frame = 0;
  if (!active) return;
  const pixels = Number(pixelSize.value);
  const photoMode = pixels === 0;
  spriteTitle.textContent = photoMode ? '등록 미리보기' : '변환된 도트';
  sprite.setAttribute('aria-label', photoMode ? '등록할 사진 미리보기' : '도트 미리보기');
  sprite.toggleAttribute('data-sprite-photo', photoMode);
  let dots;
  let message = '';
  if (active.useCutout) {
    try {
      dots = renderSprite(active.photo, active.confidence, {
        threshold: threshold(),
        overrides: active.overrides,
        isolate: active.isolate,
        preserveDetails: active.preserveDetails,
        pixels,
      });
    } catch {
      active.useCutout = false;
      syncCutoutControls();
      message = '배경을 분리하기 어려워 원래 배경을 표시했어요.';
    }
  }
  dots ??= renderPixelPhoto(active.photo, pixels);
  renderOriginal();
  sprite.width = dots.width;
  sprite.height = dots.height;
  resultContext.putImageData(dots, 0, 0);
  sprite.hidden = false;
  document.getElementById('sprite-empty').hidden = true;
  place.disabled = next.disabled = download.disabled = saving || Boolean(active.removingBackground);
  setStatus(message || (active.removingBackground ? '배경을 분리하는 중입니다.' : ''));
}

cutoutToggle.addEventListener('click', async () => {
  const specimen = active;
  if (!specimen || specimen.removingBackground) return;
  if (specimen.confidence) {
    specimen.useCutout = !specimen.useCutout;
    syncCutoutControls();
    updatePreview();
    return;
  }

  specimen.removingBackground = true;
  syncCutoutControls();
  place.disabled = next.disabled = download.disabled = true;
  setStatus('배경을 분리하는 중입니다.');
  try {
    const { photo } = specimen;
    const cutout = findPhotoCutout(photo) ?? { confidence: await segment(photo, serial), isolate: true };
    if (active !== specimen) return;
    enableCutout(specimen, cutout);
  } catch {
    if (active !== specimen) return;
    setStatus('배경을 분리하기 어려워 원래 배경을 표시했어요.');
  } finally {
    if (active === specimen) {
      specimen.removingBackground = false;
      syncCutoutControls();
      if (specimen.useCutout) updatePreview();
      else place.disabled = next.disabled = download.disabled = false;
    }
  }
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
  try {
    const photo = await readPhoto(file);
    if (id !== serial) return;
    pendingPhoto = photo;
    original.width = photo.width;
    original.height = photo.height;
    original.hidden = false;
    document.getElementById('photo-empty').hidden = true;
    active = { photo, useCutout: false };
    strength.value = '38';
    const cutout = findPhotoCutout(photo, { darkOnly: true });
    if (cutout) enableCutout(active, cutout);
    syncCutoutControls();
    editor.hidden = tools.hidden = false;
    updatePreview();
  } catch (error) {
    if (id === serial) setStatus(error.message || '사진 변환 중 문제가 생겼습니다.', true);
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

uploader.addEventListener('change', () => {
  const file = uploader.files[0];
  uploader.value = '';
  convert(file);
});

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

pixelSize.addEventListener('change', queuePreview);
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
    registrationDot.toggleAttribute('data-sprite-photo', pixelSize.value === '0');
    registrationDot.alt = pixelSize.value === '0' ? '등록할 개체 사진' : '등록할 개체의 도트';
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
  link.download = pixelSize.value === '0' ? 'aquadex-photo.png' : 'aquadex-dot.png';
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
    const { tank, id } = await savePhotoSpecimen(selected, dots, originalPhoto, {
      ...details, detailPhoto, useOriginal, displaySize,
      spriteMode: pixelSize.value === '0' ? 'photo' : undefined,
    });
    window.location.replace('./?' + new URLSearchParams({ tank, added: id }));
    return;
  } catch {
    setRegistrationStatus('이 브라우저에서 개체를 저장하지 못했습니다. 저장 공간이나 브라우저 설정을 확인해 주세요.', true);
  } finally {
    if (registrationStatus.hasAttribute('data-error')) {
      saving = false;
      previous.disabled = tankPicker.disabled = uploader.disabled = registrationFields.disabled = previewControls.disabled = false;
      place.disabled = sprite.hidden;
    }
  }
});
