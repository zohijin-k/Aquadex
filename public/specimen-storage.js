import { normalizeDisplaySize } from './display-size.js?v=9fdd7c8b0b82';
import { speciesCatalog, speciesTaxonomy, tankNames } from './specimen-catalog.js?v=8fa279daabf8';

const legacyKey = 'decapoda-atlas.marine-specimen.v1';
const pngUrl = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
// A specimen's picture as it is saved now: a photograph is WebP where the browser can write that.
const spriteUrl = /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/;
const photoUrl = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export function makeInitialStock() {
  return Object.fromEntries(Object.keys(tankNames).map(tank => [tank, []]));
}

function legacySpecimen() {
  try {
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return null;
    const stored = pngUrl.test(raw) ? { sprite: raw } : JSON.parse(raw);
    if (typeof stored?.sprite !== 'string' || !pngUrl.test(stored.sprite)) return null;
    const photo = typeof stored.photo === 'string' && photoUrl.test(stored.photo) ? stored.photo : null;
    return { id: 'legacy-marine', species: 'sanguineus', sprite: stored.sprite, photo };
  } catch {
    return null;
  }
}

let database;
function openDatabase() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('decapoda-atlas', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('stock');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = null;
    throw error;
  });
  return database;
}

async function readBrowserStock() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('stock').objectStore('stock').get('current');
    request.onsuccess = () => {
      const stock = makeInitialStock();
      const saved = request.result;
      if (saved) {
        for (const tank of Object.keys(stock)) {
          stock[tank] = (saved[tank] ?? []).filter(record => record.sprite);
        }
      } else {
        const record = legacySpecimen();
        if (record) stock.marine.push(record);
      }
      resolve(stock);
    };
    request.onerror = () => reject(request.error);
  });
}

// `temporary` marks a request that may well succeed when it is made again: nothing is known to be wrong with it.
function requestError(message, temporary) {
  return Object.assign(new Error(message), { temporary });
}

// Reading gives up on a server that has not begun to answer by then. A save is left to finish.
const patience = 20_000;
const sessionPatience = 10_000;

async function api(path, { method = 'GET', data, headers, credentials, wait = patience } = {}) {
  const waiting = new AbortController();
  const timer = method === 'GET' ? setTimeout(() => waiting.abort(), wait) : undefined;
  const response = await fetch('/api/' + path, {
    method,
    signal: waiting.signal,
    cache: 'no-store',
    credentials,
    headers: data ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => {
    // The request never got an answer: offline, or the connection dropped while the photos were sent.
    throw requestError('서버에 연결하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.', true);
  }).finally(() => clearTimeout(timer));

  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const { ok, status } = response;
    throw Object.assign(requestError(result?.error || '계정 저장 공간에 연결하지 못했어요. 다시 시도해 주세요.',
      ok || status >= 500 || [408, 429].includes(status)), { status, registrationConflict: result?.registrationConflict });
  }
  return result;
}

// Only the editor signs in. Others see the tank through its shared link, or the examples without one. This browser
// remembers that the editor signed in here, and nothing more, so that only they hear of their own catalog.
const editorKey = 'aquadex-editor-here';

function rememberEditor(signedIn) {
  try {
    if (signedIn) localStorage.setItem(editorKey, '1');
    else localStorage.removeItem(editorKey);
  } catch {
    // Without storage an outage shows the examples to the editor as well.
  }
}

export function editorWasHere() {
  try {
    return localStorage.getItem(editorKey) !== null;
  } catch {
    return false;
  }
}

export async function readSession() {
  const session = await api('session', { wait: sessionPatience });
  rememberEditor(session.authenticated === true);
  return session;
}

export const signInWithPassword = (email, password) => api('auth/login', { method: 'POST', data: { email, password } });
export async function signOut() {
  await api('auth/logout', { method: 'POST' });
  rememberEditor(false);
}
export const readStock = () => api('specimens');
export const readAquariumSettings = () => api('aquarium');
export const saveAquariumTitle = title => api('aquarium', { method: 'PUT', data: { title } });
export const saveResearcherProfile = profile => api('aquarium/researcher', { method: 'PUT', data: profile });
export const changeViewerLink = enabled => api('aquarium/share', { method: enabled ? 'POST' : 'DELETE' });
export async function readViewer(token) {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('공유 링크를 사용할 수 없어요.');
  // The tank as it was last sent is kept here with its tag. Asked with the tag, the server says only that
  // nothing has changed, and the pictures are neither read nor sent again.
  const kept = await keptViewer(token);
  const headers = { 'X-Aquadex-Viewer': token };
  try {
    const answer = await api('viewer', { headers: kept ? { ...headers, 'X-Aquadex-Known': kept.tag } : headers, credentials: 'omit' });
    if (answer.unchanged) return kept ?? await api('viewer', { headers, credentials: 'omit' });
    keepViewer(token, answer);
    return answer;
  } catch (error) {
    // The link has been withdrawn, so nothing of the tank stays behind here. An outage says no such thing.
    if (error.status === 404) await forgetViewer(token);
    throw error;
  }
}

// One shared tank is kept, in the browser's cache storage. Where there is none, as in some private windows,
// the tank is sent whole each time, as before.
const viewerStore = 'aquadex-viewer';
const viewerKey = token => '/kept-viewer?' + new URLSearchParams({ view: token });

async function keptViewer(token) {
  try {
    const stored = await (await caches.open(viewerStore)).match(viewerKey(token));
    const answer = stored && await stored.json();
    return typeof answer?.tag === 'string' && answer.stock ? answer : null;
  } catch {
    return null;
  }
}

async function forgetViewer(token) {
  try {
    await (await caches.open(viewerStore)).delete(viewerKey(token));
  } catch {
    // Without cache storage nothing was kept.
  }
}

async function keepViewer(token, answer) {
  try {
    if (typeof answer.tag !== 'string') return;
    const store = await caches.open(viewerStore);
    for (const other of await store.keys()) await store.delete(other);
    await store.put(viewerKey(token), Response.json(answer));
  } catch {
    // Then it is asked for whole the next time.
  }
}

export function removeSpecimen(record) {
  return api('specimens/' + record.id, {
    method: 'DELETE',
    headers: { 'If-Match': record.revision },
  });
}

export async function encodePhoto(image, quality = .86) {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d').putImageData(image, 0, 0);
  const maxBytes = 640 * 1024;
  const options = { type: 'image/webp', quality };
  let photo = await canvas.convertToBlob(options);
  if (photo.size <= maxBytes) return photo;

  const preview = new OffscreenCanvas(canvas.width, canvas.height);
  while (photo.size > maxBytes) {
    preview.width = Math.max(1, Math.round(preview.width * .75));
    preview.height = Math.max(1, Math.round(preview.height * .75));
    preview.getContext('2d').drawImage(canvas, 0, 0, preview.width, preview.height);
    photo = await preview.convertToBlob(options);
    if (preview.width === 1 && preview.height === 1 && photo.size > maxBytes) {
      throw new Error('저장할 수 있는 크기로 사진을 줄이지 못했어요.');
    }
  }
  return photo;
}

function encodeUpload(photo) {
  if (!photo) return Promise.resolve(null);
  if (typeof photo === 'string' && photoUrl.test(photo)) return Promise.resolve(photo);
  if (!(photo instanceof Blob)) throw new Error('사진을 확인해 주세요.');
  return new Promise((resolve, reject) => {
    const file = new FileReader();
    file.onload = () => resolve(file.result);
    file.onerror = () => reject(file.error);
    file.readAsDataURL(photo);
  });
}

export async function encodeResearcherAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('12MB 이하의 JPG, PNG, WebP 사진을 선택해 주세요.');
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('사진을 열 수 없어요. 다른 사진을 선택해 주세요.');
  });
  const size = Math.min(bitmap.width, bitmap.height);
  const output = Math.min(192, size);
  const canvas = new OffscreenCanvas(output, output);
  try {
    canvas.getContext('2d').drawImage(bitmap,
      (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, output, output);
  } finally {
    bitmap.close();
  }
  const avatar = await canvas.convertToBlob({ type: 'image/webp', quality: .84 });
  if (avatar.size > 96 * 1024) throw new Error('사진이 너무 커요. 더 작은 사진을 선택해 주세요.');
  return encodeUpload(avatar);
}

function specimenFields(sprite, fields, legacy = false) {
  const { taxonomy, traits, activity, headDirection, collectedOn, collector, collectionLocation, spriteMode } = fields;
  const name = fields.name.trim();
  const scientific = fields.scientific.trim();
  if (!legacy && !name && !scientific) throw new Error('국명과 학명 중 하나를 입력해 주세요.');
  if (!spriteUrl.test(sprite)) throw new Error('개체 이미지가 아직 준비되지 않았습니다.');
  return {
    sprite,
    spriteMode,
    displaySize: normalizeDisplaySize(fields.displaySize),
    headDirection: ['left', 'right', 'top', 'bottom'].includes(headDirection) ? headDirection : 'none',
    details: { name, scientific, taxonomy, traits, activity, collectedOn, collector, collectionLocation },
  };
}

// `id` names the specimen before it is sent. A retry after a failed reply passes the same id, so a
// specimen the server already stored is not stored a second time.
export async function savePhotoSpecimen(tank, sprite, originalPhoto, details, id = crypto.randomUUID()) {
  if (!Object.hasOwn(tankNames, tank)) throw new Error('등록할 수조를 선택해 주세요.');
  const fields = specimenFields(sprite, details);
  const [photo, detailPhoto] = await Promise.all([
    encodePhoto(originalPhoto).then(encodeUpload),
    encodeUpload(details.useOriginal ? null : details.detailPhoto),
  ]);
  const data = { id, tank, ...fields, photo, detailPhoto: detailPhoto ?? null, cutout: details.cutout };
  try {
    await api('specimens', { method: 'POST', data });
  } catch (error) {
    const conflict = error.registrationConflict;
    if (error.status !== 409 || !conflict?.revision) throw error;
    const name = fields.details.name || fields.details.scientific;
    if (!window.confirm(`이미 등록한 표본과 입력 내용이 다릅니다.\n저장된 이름: ${conflict.name}\n지금 이름: ${name}\n\n지금 입력한 정보와 사진 설정을 기존 표본에 반영할까요?`)) {
      throw new Error('기존 표본을 유지했습니다. 지금 입력한 내용은 아직 저장되지 않았습니다.');
    }
    await api('specimens/' + id, { method: 'PUT', data: { ...data, correctRegistration: true, revision: conflict.revision } });
  }
  return { tank, id };
}

export async function updatePhotoSpecimen(record, details, replacementSprite) {
  const fields = specimenFields(replacementSprite ?? record.sprite, details);
  const gallery = details.gallery && await Promise.all(details.gallery.map(item =>
    typeof item === 'number' ? item : encodeUpload(item)));
  return api('specimens/' + record.id, {
    method: 'PUT',
    data: { ...fields, gallery, cutout: details.cutout, revision: record.revision },
  });
}

// Only the picture, saved again in a lighter form; see sprite-upkeep.js.
export function resaveSprite(record, sprite) {
  if (!spriteUrl.test(sprite)) throw new Error('개체 이미지가 아직 준비되지 않았습니다.');
  return api('specimens/' + record.id + '/sprite', { method: 'PUT', data: { sprite, revision: record.revision } });
}

function importKey(accountKey) {
  return 'decapoda-atlas.imported.' + accountKey;
}

export async function browserSpecimens(accountKey) {
  try {
    if (localStorage.getItem(importKey(accountKey))) return [];
  } catch {
    // An import remains safe to retry when browser storage for the marker is unavailable.
  }
  const stock = await readBrowserStock();
  return Object.entries(stock).flatMap(([tank, records]) =>
    records.map(record => ({ tank, record })));
}

export async function importBrowserSpecimens(accountKey, entries, onProgress) {
  for (const [index, { tank, record }] of entries.entries()) {
    const entry = Object.hasOwn(speciesCatalog, record.species) ? speciesCatalog[record.species] : null;
    const details = record.details ?? {
      name: entry?.name ?? '',
      scientific: entry?.scientific ?? '',
      taxonomy: entry ? speciesTaxonomy(entry) : [],
      traits: entry?.traits ?? [],
    };
    const fields = specimenFields(record.sprite, {
      ...details,
      displaySize: record.displaySize,
      headDirection: record.headDirection,
      spriteMode: record.spriteMode,
    }, record.id === 'legacy-marine');
    const [photo, detailPhoto] = await Promise.all([
      encodeUpload(record.photo),
      encodeUpload(details.detailPhoto),
    ]);
    await api('specimens/import', {
      method: 'POST',
      data: { id: record.id, tank, ...fields, photo, detailPhoto, accountKey },
    });
    onProgress(index + 1);
  }
  try {
    localStorage.setItem(importKey(accountKey), '1');
  } catch {
    // The account copy has been saved even if its browser marker cannot be stored.
  }
}
