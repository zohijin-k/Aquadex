// Where someone was in the catalog when they opened a specimen: the search, the habitat, the pages and the
// specimen itself. It goes with the tab. The browser's own back button finds it in that entry of the history,
// and the specimen page's way back to the catalog finds it in the tab's storage.
const placeKey = 'aquadex-catalog-place';

function readStored() {
  try {
    return JSON.parse(sessionStorage.getItem(placeKey));
  } catch {
    return null;
  }
}

function store(value) {
  try {
    if (value) sessionStorage.setItem(placeKey, JSON.stringify(value));
    else sessionStorage.removeItem(placeKey);
  } catch {
    // Without storage the catalog opens from its start, as before.
  }
}

export function keepCatalogPlace(place) {
  history.replaceState({ catalogPlace: place }, '');
  store({ place });
}

// Called as a specimen's page leads back to the catalog. Coming to the catalog any other way starts it afresh.
export function returnToCatalogPlace(specimen) {
  const stored = readStored();
  if (stored?.place?.specimen === specimen) store({ ...stored, returning: true });
}

// The place to go back to, once. One kept under another account or shared tank is dropped.
export function takeCatalogPlace(scope) {
  const stored = readStored();
  const place = history.state?.catalogPlace ?? (stored?.returning ? stored.place : null);
  store(null);
  if (history.state?.catalogPlace) history.replaceState(null, '');
  return place?.scope === scope ? place : null;
}
