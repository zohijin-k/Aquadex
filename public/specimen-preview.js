import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';

export function previewStock(count, { numbered = false } = {}) {
  const entries = Object.entries(speciesCatalog);
  return Object.fromEntries(Object.keys(tankNames).map(tank => {
    const matches = entries.filter(([, species]) => species.water === tank);
    const specimens = Array.from({ length: count }, (_, index) => {
      const [species, entry] = matches[index % matches.length];
      return {
        id: tank + '-preview-' + index,
        species,
        sprite: 'assets/specimens/' + species + '.png',
        displaySize: [100, 86, 94][index % 3],
        details: { name: numbered ? entry.name + ' ' + (count - index) : entry.name, scientific: entry.scientific },
      };
    });
    return [tank, specimens];
  }));
}
