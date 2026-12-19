// Rewrites the specimen pictures that were saved as PNG before the app wrote WebP, so that a tank is a fifth
// of the size to send. Each picture is encoded by the app's own `encodeSprite` in Chromium
// (`npx playwright install chromium`), and is rewritten only if its outline comes out exactly as it was;
// small pixel drawings stay PNG. A rewritten specimen gets a new revision, as after any other change, so an
// editor who has it open is told to reload, and browsers that kept the tank fetch it again.
//
//   DATABASE_URL=postgres://… node tools/sprites-to-webp.mjs           # only lists what would change
//   DATABASE_URL=postgres://… node tools/sprites-to-webp.mjs --write   # rewrites
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

// `page` is open on any page of the app, whose encoder it borrows. Resolves with the picture as the app
// would save it now, and whether every pixel is as clear or as solid as before.
export async function encodeAgain(page, sprite) {
  return page.evaluate(async source => {
    const { encodeSprite } = await import('./sprite-renderer.js');
    const read = async from => {
      const image = new Image();
      image.src = from;
      await image.decode();
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: image.naturalWidth, height: image.naturalHeight });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      return { canvas, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const before = await read(source);
    const sprite = encodeSprite(before.canvas);
    const after = await read(sprite);
    let same = after.data.length === before.data.length;
    for (let offset = 3; same && offset < before.data.length; offset += 4) same = before.data[offset] === after.data[offset];
    return { sprite, same };
  }, sprite);
}

// `query(sql, values)` resolves with rows. Resolves with one line for every PNG picture there is.
export async function rewriteSprites({ query, page, write = false }) {
  const rows = await query("SELECT owner, id, sprite, revision FROM specimens WHERE deleted = 0 AND sprite LIKE 'data:image/png;base64,%' ORDER BY created_at, id", []);
  const report = [];
  for (const row of rows) {
    const { sprite, same } = await encodeAgain(page, row.sprite);
    const line = { id: row.id, before: row.sprite.length, after: sprite.length, outcome: 'kept as PNG' };
    if (sprite.startsWith('data:image/webp') && !same) line.outcome = 'left alone: its outline would change';
    else if (sprite.startsWith('data:image/webp')) {
      line.outcome = 'would be rewritten';
      if (write) {
        // Only if nobody has changed it since it was read.
        const changed = await query(
          'UPDATE specimens SET sprite = $1, revision = $2 WHERE owner = $3 AND id = $4 AND revision = $5 AND deleted = 0 RETURNING id',
          [sprite, randomUUID(), row.owner, row.id, row.revision],
        );
        line.outcome = changed.length ? 'rewritten' : 'left alone: changed meanwhile';
      }
    }
    report.push(line);
  }
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL to the database to rewrite.');
    process.exit(1);
  }
  const { default: pg } = await import('pg');
  const { chromium } = await import('playwright');
  const root = new URL('../public/', import.meta.url);
  // The app's encoder is a module, which a browser only loads from a server.
  const server = createServer(async (request, response) => {
    try {
      const name = new URL(request.url, 'http://localhost').pathname.slice(1);
      if (!/^[\w.-]+\.(html|js)$/.test(name)) throw new Error('not served');
      response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : 'text/html' });
      response.end(await readFile(new URL(name, root)));
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/lab.html`);
    const write = process.argv.includes('--write');
    const report = await rewriteSprites({ query: async (sql, values) => (await pool.query(sql, values)).rows, page, write });
    const kilobytes = length => Math.round(length * .75 / 1024) + ' KB';
    for (const { id, before, after, outcome } of report) console.log(`${id}  ${kilobytes(before)} -> ${kilobytes(after)}  ${outcome}`);
    const done = report.filter(line => line.outcome === (write ? 'rewritten' : 'would be rewritten'));
    const sum = key => done.reduce((total, line) => total + line[key], 0);
    console.log(`${done.length} of ${report.length} PNG pictures ${write ? 'rewritten' : 'would be rewritten (run again with --write)'}: ${kilobytes(sum('before'))} -> ${kilobytes(sum('after'))}`);
  } finally {
    await browser.close();
    await pool.end();
    server.close();
  }
}
