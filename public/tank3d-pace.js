// How finely the tank is drawn. A device that cannot keep up gets fewer pixels first, then no shadows. Often
// it was only busy for a moment, so what was given up is tried again, a step at a time, once it keeps up.

const counted = 50; // frames judged together
const slow = 30; // ms a frame, on average: it does not keep up
const easy = 22; // it does
const calm = 6; // easy judgements in a row, about five seconds, before a step back up
const trial = 12; // judgements after a step up within which slowing down is put down to it

export function qualitySteps(sharpness, shadows) {
  const steps = [{ sharpness, shadows }];
  while (sharpness > 1) {
    sharpness = Math.max(1, sharpness * .8);
    steps.push({ sharpness, shadows });
  }
  if (shadows) steps.push({ sharpness, shadows: false });
  return steps;
}

export function keepPace(steps) {
  let step = 0;
  let total = 0;
  let frames = 0;
  let easyRun = 0;
  let sinceRaise = Infinity;
  let wait = calm;

  // Told how long each frame took, answers with the step to change to, if any.
  return elapsed => {
    total += elapsed;
    if (++frames < counted) return null;
    const average = total / frames;
    total = frames = 0;
    sinceRaise++;
    easyRun = average < easy ? easyRun + 1 : 0;
    if (average >= slow) {
      // The step up was too much for it, so the next try is twice as far off: the picture must not keep changing.
      if (sinceRaise <= trial) wait *= 2;
      sinceRaise = Infinity;
      return step < steps.length - 1 ? steps[++step] : null;
    }
    if (step && easyRun >= wait) {
      easyRun = sinceRaise = 0;
      return steps[--step];
    }
    return null;
  };
}
