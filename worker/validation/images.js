import { invalid, RequestError } from './request-error.js';

const imageURL = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i;
export const maxPhotoBytes = 4 * 1024 * 1024;
export const maxAvatarBytes = 96 * 1024;
export const maxSpriteBytes = 384 * 1024;

// A specimen's own picture keeps its clear backdrop, which PNG and WebP hold and JPEG does not.
export const spriteTypes = ['image/png', 'image/webp'];
export const cutoutTypes = ['image/png'];

export function image(value, maxSize, types) {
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
  // A client-supplied MIME type alone cannot distinguish a photo from a transparent sprite.
  const prefix = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  const signatureMatches = {
    'image/png': prefix(137, 80, 78, 71, 13, 10, 26, 10),
    'image/jpeg': prefix(255, 216, 255),
    'image/webp': prefix(82, 73, 70, 70) && [87, 69, 66, 80].every((byte, i) => bytes[i + 8] === byte),
  };
  if (bytes.byteLength > maxSize || !signatureMatches[type]) throw new RequestError(400, invalid);
  return { bytes, type };
}
