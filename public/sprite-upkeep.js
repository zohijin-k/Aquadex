// Pictures that were saved as PNG before the app wrote WebP are several times as heavy as they need be,
// and a tank is sent with every one of them in it. Here they are saved again as the app saves pictures
// now: the same picture, WebP where the browser can write that. A picture is only replaced if every
// pixel of it is as clear or as solid as before, so that its outline, and with it the body the 3D tank
// builds from it, stays as it was.
import { encodeSprite } from './sprite-renderer.js?v=4be6cc5c2933';
import { resaveSprite } from './specimen-storage.js?v=b285ff2bb701';

async function read(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: image.naturalWidth, height: image.naturalHeight });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return { canvas, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
}

// Whether a picture is one of those: small pixel drawings stay PNG, as encodeSprite leaves them.
export const heavy = sprite => sprite.startsWith('data:image/png;base64,') && sprite.length >= 64 * 1024;

// The picture as the app would save it now, and whether its outline is the same.
export async function savedAnew(sprite) {
  const before = await read(sprite);
  const next = encodeSprite(before.canvas);
  const after = await read(next);
  let same = after.data.length === before.data.length;
  for (let offset = 3; same && offset < before.data.length; offset += 4) same = before.data[offset] === after.data[offset];
  return { sprite: next, same };
}

// Saves each of the editor's heavy pictures again, one after another. Resolves with how many were replaced.
// One that cannot be, because it has been changed elsewhere meanwhile or the connection is gone, is left
// for the next visit.
export async function lightenSprites(records) {
  // A browser that cannot write WebP would only make the same PNG again.
  if (!document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp')) return 0;
  let replaced = 0;
  for (const record of records) {
    try {
      const { sprite, same } = await savedAnew(record.sprite);
      if (!same || !sprite.startsWith('data:image/webp')) continue;
      await resaveSprite(record, sprite);
      replaced++;
    } catch {
      // Left as it is.
    }
  }
  return replaced;
}
