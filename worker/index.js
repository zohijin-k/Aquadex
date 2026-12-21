import { researcherAvatars } from '../public/researcher-avatars.js';

const tanks = ['freshwater', 'brackish', 'marine'];
const specimenID = /^(?:legacy-marine|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const revisions = /^[0-9a-f-]{36}$/i;
const imageURL = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i;
const maxPhotoBytes = 4 * 1024 * 1024;
const maxAvatarBytes = 96 * 1024;
const maxSpriteBytes = 384 * 1024;
const maxGalleryPhotos = 3;
const maxBodyBytes = 17 * 1024 * 1024;
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const invalid = '개체 정보와 사진을 확인해 주세요.';
const missing = '등록한 개체를 찾을 수 없어요.';
const viewerToken = /^[0-9a-f]{32}$/;
const unavailable = '공유 링크를 사용할 수 없어요.';
const changed = '다른 곳에서 개체가 변경됐어요. 페이지를 다시 열어 주세요.';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: privateHeaders });
}

async function digestText(owner) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(owner));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

const accountKey = digestText;

async function session(user) {
  const authProvider = 'email';
  if (!user) return json({ authenticated: false, authProvider });
  return json({ authenticated: true, authProvider, name: user.name, email: user.email, accountKey: await accountKey(user.owner) });
}

async function readBody(request) {
  if (
    request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
    !request.body
  ) throw new RequestError(400, invalid);

  const tooLarge = () => new RequestError(413, '사진이 너무 커요. 더 작은 사진을 선택해 주세요.');
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) throw tooLarge();
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  const parts = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBodyBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  try {
    const value = JSON.parse(parts.join(''));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // The same message covers invalid JSON and invalid specimen fields.
  }
  throw new RequestError(400, invalid);
}

// A specimen's own picture keeps its clear backdrop, which PNG and WebP hold and JPEG does not.
const spriteTypes = ['image/png', 'image/webp'];
const cutoutTypes = ['image/png'];

function image(value, maxSize, types) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxSize / 3) * 4 + 64) {
    throw new RequestError(400, invalid);
  }
  const match = imageURL.exec(value);
  if (!match || (types && !types.includes(match[1]))) throw new RequestError(400, invalid);
  const [, type, base64] = match;
  let bytes;
  try {
    const decoded = atob(base64);
    bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  } catch {
    throw new RequestError(400, invalid);
  }
  const prefix = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  const signatureMatches = {
    'image/png': prefix(137, 80, 78, 71, 13, 10, 26, 10),
    'image/jpeg': prefix(255, 216, 255),
    'image/webp': prefix(82, 73, 70, 70) && [87, 69, 66, 80].every((byte, i) => bytes[i + 8] === byte),
  };
  if (bytes.byteLength > maxSize || !signatureMatches[type]) throw new RequestError(400, invalid);
  return { bytes, type };
}

function textList(value, maxLength) {
  if (
    !Array.isArray(value) ||
    !value.every(item => typeof item === 'string' && item.trim()) ||
    value.join('\n').length > maxLength
  ) throw new RequestError(400, invalid);
  return value;
}

function collectionDate(value) {
  if (value === '') return value;
  if (
    typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    const date = new Date(value + 'T00:00:00Z');
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw new RequestError(400, '채집일을 확인해 주세요.');
}

function collectionText(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new RequestError(400, '채집자와 채집 위치를 확인해 주세요.');
  }
  return value.trim();
}

function fields(body, { legacy = false, previous = {} } = {}) {
  image(body.sprite, maxSpriteBytes, spriteTypes);
  const { headDirection, displaySize, spriteMode = previous.spriteMode ?? 'pixel' } = body;
  if (
    !['none', 'left', 'right', 'top', 'bottom'].includes(headDirection) ||
    !['pixel', 'photo', 'outline', 'illustration'].includes(spriteMode) ||
    !Number.isInteger(displaySize) || displaySize < 50 || displaySize > 150
  ) throw new RequestError(400, invalid);

  const previousDetails = previous.details ?? {};
  const {
    name, scientific, taxonomy, traits,
    activity = previousDetails.activity ?? '',
    collectedOn = previousDetails.collectedOn ?? '',
    collector = previousDetails.collector ?? '',
    collectionLocation = previousDetails.collectionLocation ?? '',
  } = body.details ?? {};
  if (
    typeof name !== 'string' || name.length > 80 ||
    typeof scientific !== 'string' || scientific.length > 160 ||
    !['', 'day', 'night'].includes(activity) ||
    (!legacy && !name.trim() && !scientific.trim())
  ) throw new RequestError(400, invalid);
  return {
    displaySize,
    headDirection,
    ...(spriteMode !== 'pixel' && { spriteMode }),
    details: {
      name: name.trim(),
      scientific: scientific.trim(),
      taxonomy: textList(taxonomy, 900),
      traits: textList(traits, 1500),
      // When it is active, where that is known: the 3D tank has a day and a night.
      ...(activity && { activity }),
      collectedOn: collectionDate(collectedOn),
      collector: collectionText(collector, 80),
      collectionLocation: collectionText(collectionLocation, 160),
    },
  };
}

function scope(db, owner, id) {
  return db.prepare('SELECT * FROM specimens WHERE owner = ? AND id = ?').bind(owner, id);
}

function galleryKeys(row) {
  return row.gallery_keys === null
    ? [row.detail_key, row.original_key].filter(Boolean)
    : JSON.parse(row.gallery_keys);
}

function assignedPhotoKeys(row) {
  if (!row || row.deleted) return new Set();
  return new Set([row.original_key, row.detail_key, JSON.parse(row.metadata).cutoutKey, ...galleryKeys(row)]);
}

function serialize(row) {
  const photos = '/api/specimens/' + row.id;
  const { details, displaySize, headDirection, spriteMode, cutoutKey } = JSON.parse(row.metadata);
  return {
    id: row.id,
    sprite: row.sprite,
    displaySize,
    headDirection,
    spriteMode,
    revision: row.revision,
    photo: row.original_key ? photos + '/photo' : null,
    ...(cutoutKey && { cutout: photos + '/cutout' }),
    gallery: galleryKeys(row).map(key => photos + '/gallery/' + key.split('/').at(-1)),
    details: { ...details, detailPhoto: row.detail_key ? photos + '/detail?rev=' + row.revision : null },
  };
}

async function list(env, owner) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM specimens WHERE owner = ? AND deleted = 0 ORDER BY created_at, id'
  ).bind(owner).all();
  const stock = Object.fromEntries(tanks.map(tank => [tank, []]));
  for (const row of results) stock[row.tank].push(serialize(row));
  return json(stock);
}

const settingsColumns = 'title, viewer_token AS "viewerToken", viewer_photos AS "viewerPhotos", ' +
  'researcher_name AS "researcherName", researcher_affiliation AS "researcherAffiliation", ' +
  'researcher_website AS "researcherWebsite", researcher_email AS "researcherEmail", ' +
  'researcher_instagram AS "researcherInstagram", researcher_avatar AS "researcherAvatar"';

async function aquariumSettings(db, owner) {
  const settings = await db.prepare(
    'SELECT ' + settingsColumns + ' FROM aquarium_settings WHERE owner = ?'
  ).bind(owner).first();
  return json(settings ?? {
    title: '', viewerToken: null, viewerPhotos: false, researcherName: '', researcherAffiliation: '',
    researcherWebsite: '', researcherEmail: '', researcherInstagram: '', researcherAvatar: '',
  });
}

async function saveAquariumTitle(request, db, owner) {
  const { title } = await readBody(request);
  if (typeof title !== 'string' || title.length > 60 || /[\r\n]/.test(title)) {
    throw new RequestError(400, '수조 문구를 한 줄, 60자 이내로 입력해 주세요.');
  }
  const settings = await db.prepare(
    'INSERT INTO aquarium_settings (owner, title) VALUES (?, ?) ' +
    'ON CONFLICT(owner) DO UPDATE SET title = excluded.title ' +
    'RETURNING ' + settingsColumns
  ).bind(owner, title.trim()).first();
  return json(settings);
}

function researcherUrl(value, label, hosts) {
  if (typeof value === 'string' && value.length <= 2048) {
    const address = value.trim();
    if (!address) return '';
    const url = URL.parse(address);
    if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      url.href.length <= 2048 && (!hosts || hosts.includes(url.host))) return url.href;
  }
  throw new RequestError(400, label + ' 주소를 확인해 주세요.');
}

async function saveResearcherProfile(request, db, owner) {
  const { name, affiliation, website = '', email = '', instagram = '', avatar } = await readBody(request);
  if (typeof name !== 'string' || name.length > 60 || /[\r\n\0]/.test(name) ||
    typeof affiliation !== 'string' || affiliation.length > 120 || /[\r\n\0]/.test(affiliation)) {
    throw new RequestError(400, '이름은 60자, 소속은 120자 이내로 한 줄씩 입력해 주세요.');
  }
  if (typeof email !== 'string' || email.length > 254 ||
    (email.trim() && !/^[^\s@:<>"(),;\\]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(email.trim()))) {
    throw new RequestError(400, '공개할 이메일 주소를 확인해 주세요.');
  }
  const homeUrl = researcherUrl(website, '홈페이지');
  const instagramUrl = researcherUrl(instagram, 'Instagram', ['instagram.com', 'www.instagram.com']);
  const preset = typeof avatar === 'string' && Object.hasOwn(researcherAvatars, avatar);
  if (avatar !== undefined && avatar !== '' && !preset) image(avatar, maxAvatarBytes);
  const avatarUpdate = avatar ?? null;
  const settings = await db.prepare(
    'INSERT INTO aquarium_settings ' +
    '(owner, researcher_name, researcher_affiliation, researcher_website, researcher_email, ' +
    'researcher_instagram, researcher_avatar) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, \'\')) ' +
    'ON CONFLICT(owner) DO UPDATE SET researcher_name = excluded.researcher_name, ' +
    'researcher_affiliation = excluded.researcher_affiliation, researcher_website = excluded.researcher_website, ' +
    'researcher_email = excluded.researcher_email, researcher_instagram = excluded.researcher_instagram, ' +
    'researcher_avatar = COALESCE(?, aquarium_settings.researcher_avatar) ' +
    'RETURNING ' + settingsColumns
  ).bind(owner, name.trim(), affiliation.trim(), homeUrl, email.trim(), instagramUrl, avatarUpdate, avatarUpdate).first();
  return json(settings);
}

async function enableViewer(db, owner) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const settings = await db.prepare(
    'INSERT INTO aquarium_settings (owner, viewer_token, viewer_photos) VALUES (?, ?, TRUE) ' +
    'ON CONFLICT(owner) DO UPDATE SET ' +
    'viewer_photos = aquarium_settings.viewer_photos OR aquarium_settings.viewer_token IS NULL, ' +
    'viewer_token = COALESCE(aquarium_settings.viewer_token, excluded.viewer_token) ' +
    'RETURNING ' + settingsColumns
  ).bind(owner, token).first();
  return json(settings);
}

async function disableViewer(db, owner) {
  await db.prepare(
    'UPDATE aquarium_settings SET viewer_token = NULL, viewer_photos = FALSE WHERE owner = ?'
  ).bind(owner).run();
  return aquariumSettings(db, owner);
}

function readViewerToken(request) {
  const token = request.headers.get('X-Aquadex-Viewer');
  if (!token || !viewerToken.test(token)) throw new RequestError(404, unavailable);
  return token;
}

// What a shared tank shows, apart from the specimens' pictures and photos: together with each specimen's
// revision, which changes whenever anything of it does, this tells whether the tank is as a visitor last saw it.
const viewerColumns = 'a.title, a.viewer_photos, a.researcher_name, a.researcher_affiliation, a.researcher_website, ' +
  'a.researcher_email, a.researcher_instagram, ' +
  'CASE WHEN row_number() OVER (ORDER BY s.created_at, s.id) = 1 THEN a.researcher_avatar END AS researcher_avatar, ' +
  's.tank, s.revision';
const viewerRows = ' FROM aquarium_settings a LEFT JOIN specimens s ON s.owner = a.owner AND s.deleted = 0 ' +
  'WHERE a.viewer_token = ? ORDER BY s.created_at, s.id';

// The number is for the shape of the answer: one more whenever that changes, so that no browser keeps an old one.
const viewerTagForm = /^[0-9a-f]{32}$/;
async function viewerTag(rows) {
  const { title, viewer_photos, researcher_name, researcher_affiliation, researcher_website, researcher_email, researcher_instagram, researcher_avatar } = rows[0];
  const told = JSON.stringify([2, title, viewer_photos, researcher_name, researcher_affiliation, researcher_website, researcher_email,
    researcher_instagram, researcher_avatar, rows.map(row => [row.tank, row.revision])]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(told));
  return Array.from(new Uint8Array(digest).subarray(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
}

// A visitor's browser keeps the tank with its tag, and sends the tag when it asks again. If the tank is
// still so, it is told only that: the pictures, most of what there is to send, are neither read nor sent.
// The tag comes in a header of the app's own and not as If-None-Match, which the host answers by itself
// after the whole tank has been read and sent as far as its edge.
async function readViewer(db, request) {
  const token = readViewerToken(request);
  const known = request.headers.get('X-Aquadex-Known');
  if (known && viewerTagForm.test(known)) {
    const { results } = await db.prepare('SELECT ' + viewerColumns + viewerRows).bind(token).all();
    if (!results.length) throw new RequestError(404, unavailable);
    if (known === await viewerTag(results)) return json({ unchanged: true });
  }
  const { results } = await db.prepare(
    'SELECT ' + viewerColumns + ', s.sprite, s.metadata, s.gallery_keys, s.detail_key, s.original_key' + viewerRows
  ).bind(token).all();
  if (!results.length) throw new RequestError(404, unavailable);

  const stock = Object.fromEntries(tanks.map(tank => [tank, []]));
  for (const row of results) {
    if (row.tank === null) continue;
    const { details, displaySize, headDirection, spriteMode } = JSON.parse(row.metadata);
    const classification = (details.taxonomy ?? []).join(' ');
    const motionGroup = /게하목|집게하목|Brachyura|Anomura/i.test(classification) ? 'Brachyura'
      : /생이하목|Caridea/i.test(classification) ? 'Caridea' : '';
    const records = stock[row.tank];
    records.push({
      id: String(records.length), revision: row.revision, sprite: row.sprite, displaySize, headDirection, motionGroup,
      spriteMode,
      photoCount: row.viewer_photos ? galleryKeys(row).length : 0,
      details: { name: details.name, scientific: details.scientific, taxonomy: details.taxonomy ?? [], ...(details.activity && { activity: details.activity }) },
    });
  }
  const { title, researcher_name, researcher_affiliation, researcher_website, researcher_email, researcher_instagram, researcher_avatar } = results[0];
  const researcher = {
    name: researcher_name, affiliation: researcher_affiliation, website: researcher_website,
    email: researcher_email, instagram: researcher_instagram, avatar: researcher_avatar,
  };
  return json({ tag: await viewerTag(results), title, researcher, stock });
}

async function readViewerPhoto(env, token, revision, index) {
  const row = await env.DB.prepare(
    'SELECT s.gallery_keys, s.detail_key, s.original_key FROM aquarium_settings a ' +
    'JOIN specimens s ON s.owner = a.owner AND s.deleted = 0 ' +
    'WHERE a.viewer_token = ? AND a.viewer_photos AND s.revision = ?'
  ).bind(token, revision).first();
  const key = row && galleryKeys(row)[index];
  return storedPhotoResponse(env.BUCKET, key);
}

async function putPhoto(bucket, photo, written) {
  if (!photo) return null;
  const key = 'specimen-photos/' + crypto.randomUUID();
  // A committed upload can lose its acknowledgement. Track our unique key before the await.
  written.push(key);
  await bucket.put(key, photo.bytes, { httpMetadata: { contentType: photo.type } });
  return key;
}

// Files no row refers to any more. A failed deletion is tried once more; if that fails too, the
// request still succeeds (the row is already right), and the log names the files left in the bucket.
async function cleanup(bucket, keys) {
  const paths = keys.filter(Boolean);
  if (!paths.length) return;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await bucket.delete(paths);
      return;
    } catch (error) {
      if (attempt === 2) console.error('Photo cleanup failed', paths.join(' '), error);
    }
  }
}

// Only the original registration (or its confirmed correction) may be replayed.
// A normal edit removes this metadata, so an old form cannot overwrite a newer edit.
async function registrationStamp(body, metadata) {
  const original = await digestText(body.photo);
  const content = await digestText(JSON.stringify([metadata, body.sprite, body.detailPhoto ?? null, body.cutout ?? null]));
  return { original, content };
}

function replayRegistration(row, body, stamp) {
  if (!row || row.deleted || row.tank !== body.tank) throw new RequestError(409, changed);
  const { registration, details } = JSON.parse(row.metadata);
  if (!registration || registration.revision !== row.revision || registration.original !== stamp.original) {
    throw new RequestError(409, changed);
  }
  if (registration.content === stamp.content) return json({ id: body.id });
  return json({
    error: '이 사진은 이미 등록됐어요. 저장된 내용과 지금 입력한 내용이 달라요.',
    registrationConflict: { revision: row.revision, name: details.name || details.scientific },
  }, 409);
}

async function create(request, env, owner, importing) {
  const body = await readBody(request);
  if (importing && body.accountKey !== await accountKey(owner)) {
    throw new RequestError(409, '로그인한 계정이 바뀌었어요. 마이페이지를 다시 열어 주세요.');
  }
  if (!tanks.includes(body.tank) || !specimenID.test(body.id)) throw new RequestError(400, invalid);
  const existing = await scope(env.DB, owner, body.id).first();
  if (existing && importing) return json({ id: body.id });

  const legacy = importing && body.id === 'legacy-marine';
  const metadata = fields(body, { legacy });
  const original = legacy && body.photo == null ? null : image(body.photo, maxPhotoBytes);
  const detail = body.detailPhoto == null ? null : image(body.detailPhoto, maxPhotoBytes);
  const cutout = body.cutout === undefined ? null : image(body.cutout, maxSpriteBytes, cutoutTypes);
  const revision = crypto.randomUUID();
  if (!importing) {
    metadata.registration = { ...await registrationStamp(body, metadata), revision };
    if (existing) return replayRegistration(existing, body, metadata.registration);
  }
  const written = [];
  let saved;
  try {
    const originalKey = await putPhoto(env.BUCKET, original, written);
    const detailKey = await putPhoto(env.BUCKET, detail, written);
    if (cutout) metadata.cutoutKey = await putPhoto(env.BUCKET, cutout, written);
    saved = await env.DB.prepare(
      'INSERT INTO specimens (owner, id, tank, sprite, metadata, original_key, detail_key, revision, created_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner, id) DO NOTHING'
    ).bind(owner, body.id, body.tank, body.sprite, JSON.stringify(metadata), originalKey, detailKey, revision, Date.now()).run();
  } catch (error) {
    // A write can succeed even if its reply is lost. Keep anything the row references.
    const current = assignedPhotoKeys(await scope(env.DB, owner, body.id).first());
    await cleanup(env.BUCKET, written.filter(key => !current.has(key)));
    throw error;
  }
  if (!saved.meta.changes) {
    await cleanup(env.BUCKET, written);
    if (!importing) return replayRegistration(await scope(env.DB, owner, body.id).first(), body, metadata.registration);
  }
  return json({ id: body.id }, saved.meta.changes ? 201 : 200);
}

function photoResponse(bucket, row, field) {
  const key = field === 'photo' ? row.original_key
    : field === 'detail' ? row.detail_key
      : field === 'cutout' ? JSON.parse(row.metadata).cutoutKey
        : galleryKeys(row).find(item => item === 'specimen-photos/' + field);
  return storedPhotoResponse(bucket, key);
}

async function storedPhotoResponse(bucket, key) {
  const photo = key && await bucket.get(key);
  if (!photo) throw new RequestError(404, '사진을 찾을 수 없어요.');
  return new Response(photo.body, {
    headers: { ...privateHeaders, 'Content-Type': photo.httpMetadata.contentType },
  });
}

function verifyRevision(row, revision) {
  if (!revisions.test(revision ?? '') || row.revision !== revision) throw new RequestError(409, changed);
}

async function update(request, env, owner, row) {
  const body = await readBody(request);
  verifyRevision(row, body.revision);
  const previousMetadata = JSON.parse(row.metadata);
  const correcting = body.correctRegistration === true;
  const metadata = fields(body, correcting ? {} : { previous: previousMetadata });
  if (correcting && (body.tank !== row.tank || body.gallery !== undefined || body.detailPhoto === undefined ||
      !previousMetadata.registration || previousMetadata.registration.revision !== row.revision ||
      typeof body.photo !== 'string' || await digestText(body.photo) !== previousMetadata.registration.original)) {
    throw new RequestError(409, changed);
  }
  const cutout = body.cutout === undefined ? null : image(body.cutout, maxSpriteBytes, cutoutTypes);
  const previous = galleryKeys(row);
  let photos;
  if (body.gallery !== undefined) {
    if (!Array.isArray(body.gallery) || body.gallery.length > maxGalleryPhotos) {
      throw new RequestError(400, invalid);
    }
    const used = new Set();
    photos = body.gallery.map(item => {
      if (typeof item === 'string') return image(item, maxPhotoBytes);
      if (!Number.isInteger(item) || !previous[item] || used.has(item)) throw new RequestError(400, invalid);
      used.add(item);
      return previous[item];
    });
  }
  const newDetail = body.detailPhoto == null ? null : image(body.detailPhoto, maxPhotoBytes);
  const written = [];
  let saved;
  let detailKey = row.detail_key;
  let nextGallery = previous;
  let galleryColumn = row.gallery_keys;
  const revision = crypto.randomUUID();
  try {
    if (correcting) metadata.registration = { ...await registrationStamp(body, metadata), revision };
    const cutoutKey = cutout ? await putPhoto(env.BUCKET, cutout, written) : correcting ? null : previousMetadata.cutoutKey;
    if (cutoutKey) metadata.cutoutKey = cutoutKey;
    if (photos) {
      nextGallery = [];
      for (const photo of photos) {
        nextGallery.push(typeof photo === 'string' ? photo : await putPhoto(env.BUCKET, photo, written));
      }
      galleryColumn = JSON.stringify(nextGallery);
      if (!nextGallery.includes(detailKey)) detailKey = null;
    } else if (body.detailPhoto !== undefined) {
      detailKey = await putPhoto(env.BUCKET, newDetail, written);
      nextGallery = [detailKey, row.original_key].filter(Boolean);
      galleryColumn = null;
    }
    saved = await env.DB.prepare(
      'UPDATE specimens SET sprite = ?, metadata = ?, detail_key = ?, gallery_keys = ?, revision = ? ' +
      'WHERE owner = ? AND id = ? AND revision = ? AND deleted = 0'
    ).bind(body.sprite, JSON.stringify(metadata), detailKey, galleryColumn, revision, owner, row.id, row.revision).run();
  } catch (error) {
    // A write can succeed even if its reply is lost. If the row carries this request's revision, the
    // update landed: finish it below, so the photos it replaced are removed and the editor gets the revision.
    const current = await scope(env.DB, owner, row.id).first();
    if (current?.revision !== revision) {
      const assigned = assignedPhotoKeys(current);
      await cleanup(env.BUCKET, written.filter(key => !assigned.has(key)));
      throw error;
    }
    saved = { meta: { changes: 1 } };
  }
  if (!saved.meta.changes) {
    await cleanup(env.BUCKET, written);
    throw new RequestError(409, changed);
  }
  const retained = new Set([row.original_key, detailKey, metadata.cutoutKey, ...nextGallery]);
  await cleanup(env.BUCKET, [...assignedPhotoKeys(row)].filter(key => !retained.has(key)));
  return json({ id: row.id, revision });
}

// Saves only the picture again: the same picture in a lighter form, as the editor's browser makes it from
// one saved as PNG. Nothing else of the specimen changes but its revision.
async function resaveSprite(request, env, owner, row) {
  const body = await readBody(request);
  verifyRevision(row, body.revision);
  image(body.sprite, maxSpriteBytes, spriteTypes);
  const revision = crypto.randomUUID();
  const saved = await env.DB.prepare(
    'UPDATE specimens SET sprite = ?, revision = ? WHERE owner = ? AND id = ? AND revision = ? AND deleted = 0'
  ).bind(body.sprite, revision, owner, row.id, row.revision).run();
  if (!saved.meta.changes) throw new RequestError(409, changed);
  return json({ id: row.id, revision });
}

async function remove(request, env, owner, row) {
  verifyRevision(row, request.headers.get('If-Match'));
  let result;
  try {
    result = await env.DB.prepare(
      "UPDATE specimens SET deleted = 1, sprite = '', metadata = '', original_key = NULL, detail_key = NULL, gallery_keys = NULL " +
      'WHERE owner = ? AND id = ? AND revision = ? AND deleted = 0'
    ).bind(owner, row.id, row.revision).run();
  } catch (error) {
    // If the removal landed although its reply was lost, nothing refers to the photos any more: remove them too.
    if (!(await scope(env.DB, owner, row.id).first())?.deleted) throw error;
    result = { meta: { changes: 1 } };
  }
  if (!result.meta.changes) throw new RequestError(409, changed);
  await cleanup(env.BUCKET, [...assignedPhotoKeys(row)]);
  return json({ id: row.id });
}

async function api(request, env, url) {
  const { method } = request;
  const { pathname } = url;
  if (pathname === '/api/viewer' && method === 'GET') return readViewer(env.DB, request);
  const sharedPhoto = /^\/api\/viewer\/photos\/([0-9a-f-]{36})\/([0-2])$/i.exec(pathname);
  if (sharedPhoto && method === 'GET') {
    const [, revision, index] = sharedPhoto;
    return readViewerPhoto(env, readViewerToken(request), revision, Number(index));
  }
  const user = await env.authenticate?.(request);
  if (pathname === '/api/session' && method === 'GET') return session(user);
  if (!user) throw new RequestError(401, '로그인해 주세요.');
  const { owner } = user;

  if (!['GET', 'HEAD'].includes(method)) {
    const origin = request.headers.get('Origin');
    if (origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      throw new RequestError(403, '아쿠아덱스에서 다시 시도해 주세요.');
    }
  }

  if (pathname === '/api/aquarium') {
    if (method === 'GET') return aquariumSettings(env.DB, owner);
    if (method === 'PUT') return saveAquariumTitle(request, env.DB, owner);
  }
  if (pathname === '/api/aquarium/researcher' && method === 'PUT') return saveResearcherProfile(request, env.DB, owner);
  if (pathname === '/api/aquarium/share') {
    if (method === 'POST') return enableViewer(env.DB, owner);
    if (method === 'DELETE') return disableViewer(env.DB, owner);
  }
  if (pathname === '/api/specimens') {
    if (method === 'GET') return list(env, owner);
    if (method === 'POST') return create(request, env, owner, false);
  }
  if (pathname === '/api/specimens/import' && method === 'POST') return create(request, env, owner, true);

  const match = /^\/api\/specimens\/([^/]+)(?:\/(photo|detail|cutout|sprite|gallery\/[0-9a-f-]{36}))?$/.exec(pathname);
  if (match && specimenID.test(match[1])) {
    const [, id, field] = match;
    const row = await scope(env.DB, owner, id).first();
    if (!row || row.deleted) throw new RequestError(404, missing);
    if (field === 'sprite') {
      if (method === 'PUT') return resaveSprite(request, env, owner, row);
      throw new RequestError(404, '요청한 페이지를 찾을 수 없어요.');
    }
    if (field && method === 'GET') return photoResponse(env.BUCKET, row, field.replace(/^gallery\//, ''));
    if (!field && method === 'PUT') return update(request, env, owner, row);
    if (!field && method === 'DELETE') return remove(request, env, owner, row);
  }
  throw new RequestError(404, '요청한 페이지를 찾을 수 없어요.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    try {
      return await api(request, env, url);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      console.error('Specimen storage request failed', error?.code ?? error?.name ?? 'Error');
      return json({ error: '계정의 저장 데이터를 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 500);
    }
  },
};
