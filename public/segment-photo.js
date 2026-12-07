let worker;
let nextRequest = 0;
const requests = new Map();

// Resolves with the specimen's matte: `confidence` is its 0-255 opacity per pixel, and `colours` is the
// photo with the backdrop taken out of the pixels along its edge. `backdrop` is the mask a plain dark
// backdrop was already separated with, if there is one; the model's matte then keeps its gaps.
export async function segmentPhoto(photo, backdrop) {
  if (!worker) {
    worker = new Worker(new URL('./segment-worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }) => {
      const request = requests.get(data.id);
      if (!request) return;
      requests.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve({ confidence: data.confidence, colours: data.colours });
    });
    worker.addEventListener('error', () => {
      for (const request of requests.values()) request.reject(new Error('Worker load failed'));
      requests.clear();
      worker.terminate();
      worker = undefined;
    });
  }
  const id = ++nextRequest;
  return new Promise((resolve, reject) => {
    requests.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, photo, backdrop });
    } catch (error) {
      requests.delete(id);
      reject(error);
    }
  });
}
