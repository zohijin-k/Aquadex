// Shows over an image stage that work on it is under way: the image dims under the skeleton's sweeping
// sheen, and a label with a spinner says what is happening. A quiet mark only shows the label, for work
// that leaves the image usable meanwhile. The label is for sight only: each page already announces the
// same step in its own status line.
export function markBusy(stage, label, { quiet = false } = {}) {
  let overlay = stage.querySelector(':scope > .stage-busy');
  if (!label) {
    overlay?.remove();
    stage.removeAttribute('data-busy');
    return;
  }
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'stage-busy';
    overlay.setAttribute('aria-hidden', 'true');
    const badge = document.createElement('span');
    badge.className = 'stage-busy-label';
    const spinner = document.createElement('span');
    spinner.className = 'stage-busy-spinner';
    badge.append(spinner, document.createElement('span'));
    overlay.append(badge);
    stage.append(overlay);
  }
  overlay.querySelector('.stage-busy-label > :last-child').textContent = label;
  stage.dataset.busy = quiet ? 'quiet' : 'full';
}

// Lets the browser draw the mark before work that holds the page up.
export function nextPaint() {
  return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
}
