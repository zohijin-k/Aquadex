// Whether the tank can be shown in three dimensions ('deep') or has to fall back to the flat one ('pixel').
let found;

// What this browser can draw with: nothing, its processor alone, or a graphics processor.
function drawingPower() {
  if (found) return found;
  found = 'none';
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    if (context) {
      const names = context.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(context.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : context.RENDERER));
      // Asking for a context without a "performance caveat" is not enough: Chromium gives one anyway.
      found = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer) ? 'software' : 'graphics';
      context.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* Then there is nothing to draw with. */ }
  return found;
}

export function drawsInSoftware() {
  return drawingPower() === 'software';
}

// Drawing without a graphics processor is too slow to be worth it, unless the address asks for it (?look=3d).
export function chooseLook(asked) {
  return drawingPower() === 'graphics' || (asked === '3d' && drawsInSoftware()) ? 'deep' : 'pixel';
}
