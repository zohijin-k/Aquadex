// The distance from every cell of a grid to the nearest marked one, and which one that is. A tank asks for
// this several times for each specimen, and on a phone it was most of the wait before the tank appeared,
// so it takes a fixed number of steps per cell and leaves nothing for the garbage collector in between.

// First the nearest marked cell in the same column, by a scan down and a scan up. Then, along each row, the
// lower envelope of the parabolas that those distances make (Felzenszwalb and Huttenlocher).
export function distances(marked, width, height) {
  const size = width * height;
  const distance = new Float64Array(size);
  const nearest = new Int32Array(size);
  // The row of the nearest marked cell in the column, or -1 where the column has none.
  const row = new Int32Array(size);
  for (let x = 0; x < width; x++) row[x] = marked[x] ? 0 : -1;
  for (let y = 1, i = width; y < height; y++) {
    for (let x = 0; x < width; x++, i++) row[i] = marked[i] ? y : row[i - width];
  }
  for (let y = height - 2, i = size - width - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--, i--) {
      const below = row[i + width];
      if (below > y && (row[i] < 0 || below - y < y - row[i])) row[i] = below;
    }
  }
  const hull = new Int32Array(width);
  const value = new Float64Array(width);
  const edge = new Float64Array(width + 1);
  for (let y = 0; y < height; y++) {
    const start = y * width;
    let last = -1;
    for (let x = 0; x < width; x++) {
      const from = row[start + x];
      if (from < 0) continue;
      const own = (from - y) * (from - y) + x * x;
      let cross = -Infinity;
      while (last >= 0) {
        cross = (own - value[last]) / (2 * (x - hull[last]));
        if (cross > edge[last]) break;
        last--;
        cross = -Infinity;
      }
      last++;
      hull[last] = x;
      value[last] = own;
      edge[last] = cross;
    }
    if (last < 0) {
      // Nothing is marked anywhere.
      for (let x = 0; x < width; x++) { distance[start + x] = 1e6; nearest[start + x] = start + x; }
      continue;
    }
    for (let x = 0, k = 0; x < width; x++) {
      while (k < last && edge[k + 1] < x) k++;
      const column = hull[k];
      const from = row[start + column];
      distance[start + x] = Math.sqrt((x - column) * (x - column) + (y - from) * (y - from));
      nearest[start + x] = from * width + column;
    }
  }
  return { distance, nearest };
}
