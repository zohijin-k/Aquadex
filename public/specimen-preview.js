import { speciesCatalog, tankNames } from './specimen-catalog.js?v=0a6ae0cffaed';

export function previewSpecimenHref(record, tank, returnTo) {
  const params = new URLSearchParams({ from: tank, id: record.id, preview: 'catalog' });
  if (returnTo) params.set('return', returnTo);
  return 'specimen.html?' + params;
}

export function previewStock(count, { numbered = false } = {}) {
  const entries = Object.entries(speciesCatalog);
  return Object.fromEntries(Object.keys(tankNames).map(tank => {
    const examples = entries.filter(([, species]) => species.water === tank).map(([species, entry], index) => ({
      species,
      sprite: 'assets/specimens/' + species + '.png',
      spriteMode: entry.spriteMode,
      displaySize: [100, 86, 94][index % 3],
      details: { name: entry.name, scientific: entry.scientific },
    }));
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
