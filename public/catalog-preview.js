import { previewStock } from './specimen-preview.js?v=99fdcb46ce62';

export function catalogPreviewStock() {
  const stock = previewStock();
  stock.freshwater.push({
    id: 'freshwater-preview-juvenile',
    sprite: 'assets/specimens/preview-macrobrachium-juvenile.png',
    details: { name: '두드럭징거미새우 (어린 개체)', scientific: 'Macrobrachium koreana' },
  });
  return stock;
}
