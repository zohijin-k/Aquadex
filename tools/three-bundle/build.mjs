// Builds public/assets/three-0.187.0/three.min.js: the parts of three.js that the 3D tank uses, in one
// minified file. Neither package is a dependency of the site, so install them somewhere else first:
//
//   dir=$(mktemp -d) && npm install --prefix "$dir" three@0.187.0 esbuild@0.28.2
//   node tools/three-bundle/build.mjs "$dir"
//
// After using something new from three.js in public/tank3d*.js, add it to entry.js and build again;
// test/tank3d.test.js fails while one is missing.
import { createRequire } from 'node:module';
import { copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packages = resolve(process.argv[2] ?? '.');
const { buildSync } = createRequire(join(packages, 'package.json'))('esbuild');
const out = fileURLToPath(new URL('../../public/assets/three-0.187.0/', import.meta.url));
buildSync({
  entryPoints: [fileURLToPath(new URL('entry.js', import.meta.url))],
  nodePaths: [join(packages, 'node_modules')],
  outfile: join(out, 'three.min.js'),
  bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none',
  banner: { js: '/* three.js 0.187.0, MIT License, see LICENSE in this folder */' },
});
copyFileSync(join(packages, 'node_modules/three/LICENSE'), join(out, 'LICENSE'));
