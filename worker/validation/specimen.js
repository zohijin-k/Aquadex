import { invalid, RequestError } from './request-error.js';
import { image, maxSpriteBytes, spriteTypes } from './images.js';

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

// Older editors omit collection fields. Missing keys retain the saved metadata,
// while explicit empty strings clear the corresponding value.
export function specimenFields(body, { legacy = false, previous = {} } = {}) {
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
