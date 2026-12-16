// Joins still lossy WebP pictures of one size into an animated WebP. `frames` are { image: Buffer, lasts: ms }.
// Layout: https://developers.google.com/speed/webp/docs/riff_container
export function animate(frames, width, height) {
  const threeBytes = value => [value & 255, (value >> 8) & 255, (value >> 16) & 255];
  const chunk = (name, body) => {
    const head = Buffer.alloc(8);
    head.write(name, 0, 'latin1');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
  };
  const canvas = chunk('VP8X', Buffer.from([0x02, 0, 0, 0, ...threeBytes(width - 1), ...threeBytes(height - 1)]));
  const loop = chunk('ANIM', Buffer.from([0, 0, 0, 255, 0, 0]));
  const pictures = frames.map(({ image, lasts }) => chunk('ANMF', Buffer.concat([
    // Each covers the whole canvas and replaces the one before it.
    Buffer.from([0, 0, 0, 0, 0, 0, ...threeBytes(width - 1), ...threeBytes(height - 1), ...threeBytes(Math.round(lasts)), 0x02]),
    chunk('VP8 ', lossyData(image)),
  ])));
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), canvas, loop, ...pictures]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

function lossyData(image) {
  for (let at = 12; at < image.length;) {
    const size = image.readUInt32LE(at + 4);
    if (image.toString('latin1', at, at + 4) === 'VP8 ') return image.subarray(at + 8, at + 8 + size);
    at += 8 + size + size % 2;
  }
  throw new Error('not a lossy WebP picture');
}
