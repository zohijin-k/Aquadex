// Browsers may keep a module or picture for as long as its URL stays the same, so pages and modules
// refer to each other as `file?v=<first 12 hex digits of the file's SHA-256>`. After changing a file
// under public/, run `node tools/stamp.mjs` to rewrite every such reference until none is stale (a
// changed module changes the files that import it, and so on). `--check` only lists stale references.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function staleStamps(root, { write = false } = {}) {
  const files = readdirSync(root).filter(name => /\.(js|html|css)$/.test(name));
  const hash = name => createHash('sha256').update(readFileSync(join(root, name))).digest('hex').slice(0, 12);
  const stale = [];
  for (let round = 0, changed = true; changed && round < 20; round++) {
    changed = false;
    for (const file of files) {
      const text = readFileSync(join(root, file), 'utf8');
      const next = text.replace(/((?:assets\/)?[\w.-]+\.(?:js|css|png|jpg|svg|webp))\?v=([0-9a-f]{12})/g, (all, name, value) => {
        let current;
        try { current = hash(name); } catch { return all; }
        if (current === value) return all;
        stale.push(file + ' -> ' + name);
        return name + '?v=' + current;
      });
      if (next !== text && write) {
        writeFileSync(join(root, file), next);
        changed = true;
      }
    }
  }
  return stale;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stale = staleStamps(fileURLToPath(new URL('../public/', import.meta.url)), { write: !process.argv.includes('--check') });
  console.log(stale.length ? stale.join('\n') : 'all stamps current');
  if (process.argv.includes('--check') && stale.length) process.exit(1);
}
