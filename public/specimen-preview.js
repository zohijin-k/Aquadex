import { speciesCatalog, tankNames } from './specimen-catalog.js?v=61c803f87555';

const freshwaterExamples = [
  {
    sprite: 'assets/specimens/preview-neocaridina.png',
    headDirection: 'top',
    displaySize: 78,
    details: { name: '새뱅이', scientific: 'Neocaridina denticulata' },
  },
  {
    sprite: 'assets/specimens/preview-macrobrachium-adult.png',
    headDirection: 'top',
    displaySize: 112,
    details: { name: '두드럭징거미새우', scientific: 'Macrobrachium koreana' },
  },
  {
    sprite: 'assets/specimens/preview-geothelphusa.png',
    motionGroup: 'Brachyura',
    displaySize: 106,
    details: { name: '', scientific: 'Geothelphusa dehaani' },
  },
];

export function previewStock(count, { numbered = false } = {}) {
  const entries = Object.entries(speciesCatalog);
  return Object.fromEntries(Object.keys(tankNames).map(tank => {
    const examples = entries.filter(([, species]) => species.water === tank).map(([species, entry], index) => ({
      species,
      sprite: 'assets/specimens/' + species + '.png',
      displaySize: [100, 86, 94][index % 3],
      details: { name: entry.name, scientific: entry.scientific },
    }));
    if (tank === 'freshwater') examples.push(...freshwaterExamples);
    const length = count ?? examples.length;
    const specimens = Array.from({ length }, (_, index) => {
      const example = examples[index % examples.length];
      const { name } = example.details;
      return {
        ...example,
        id: tank + '-preview-' + index,
        details: { ...example.details, name: numbered && name ? name + ' ' + (length - index) : name },
      };
    });
    return [tank, specimens];
  }));
}
