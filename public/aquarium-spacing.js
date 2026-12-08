const gap = 1;
const lookAhead = 2.4;
const verticalDetourSpeed = 4.2;
const partingSpeed = 3;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// How far two boxes reach into each other, along the axis where they would part soonest.
export function overlapDepth(a, b, ax, ay, bx, by) {
  const across = a.halfWidth + b.halfWidth + gap - Math.abs(ax - bx);
  const up = (a.height + b.height) / 2 + gap - Math.abs((ay + a.height / 2) - (by + b.height / 2));
  return across > 0 && up > 0 ? Math.min(across, up) : 0;
}

// How much clear water lies between two boxes, in widths of the tank: positive when apart, negative when they overlap.
export function separation(a, b, ax, ay, bx, by, aspect = 1) {
  const across = Math.abs(ax - bx) - a.halfWidth - b.halfWidth;
  const up = (Math.abs((ay + a.height / 2) - (by + b.height / 2)) - (a.height + b.height) / 2) / aspect;
  return Math.max(across, up);
}

export function placeActor(actor, neighbors) {
  const preferredX = actor.x;
  const preferredY = actor.y;
  const crowding = (x, y) => neighbors.reduce((sum, other) => sum + overlapDepth(actor, other, x, y, other.x, other.y), 0);
  if (!crowding(preferredX, preferredY)) return;
  // A walker keeps to the sand: it is drawn further forward or back on it, never lifted into the water.
  const levels = actor.swimmer ? [preferredY, 36, 51, 66, actor.high, actor.low] : [preferredY];
  if (!actor.swimmer) for (let level = actor.low; level <= actor.high + .01; level += 1.5) levels.push(level);
  let best;
  for (const level of levels) {
    const y = clamp(level, actor.low, actor.high);
    for (let x = actor.from; x <= actor.to; x += 1) {
      // Where every spot is taken, the one that overlaps least will do.
      const distance = crowding(x, y) * 1000 + Math.abs(x - preferredX) + 2 * Math.abs(y - preferredY);
      if (!best || distance < best.distance) best = { x, y, distance };
    }
  }
  if (!best) return;
  actor.x = best.x;
  actor.y = best.y;
}

function axisWindow(distance, speed, clearance) {
  if (Math.abs(speed) < .01) {
    return Math.abs(distance) < clearance ? [-Infinity, Infinity] : [Infinity, -Infinity];
  }
  const near = (-clearance - distance) / speed;
  const far = (clearance - distance) / speed;
  return [Math.min(near, far), Math.max(near, far)];
}

function timeToMeet(a, b, va, vb, delta) {
  const [xIn, xOut] = axisWindow(a.x - b.x, (va.dx - vb.dx) / delta, a.halfWidth + b.halfWidth + gap + 1);
  const centers = a.y + a.height / 2 - (b.y + b.height / 2);
  const [yIn, yOut] = axisWindow(centers, (va.dy - vb.dy) / delta, (a.height + b.height) / 2 + gap + 1);
  const enter = Math.max(0, xIn, yIn);
  const leave = Math.min(lookAhead, xOut, yOut);
  return enter < leave ? enter : Infinity;
}

function canMove(step) {
  return Math.abs(step.dx) + Math.abs(step.dy) > .0001;
}

function noteAvoidance(a, b, intent, peerIntent, response, level, side) {
  if (!canMove(intent) || level <= response.level) return;
  response.level = level;
  const moveUp = a.y + a.height / 2 > b.y + b.height / 2;
  const roomAbove = a.high - a.y;
  const roomBelow = a.y - a.low;
  const bothSwim = a.swimmer && b.swimmer && canMove(peerIntent);
  const direction = bothSwim ? side : (moveUp ? 1 : -1);
  const hasRoom = direction > 0 ? roomAbove >= 4 : roomBelow >= 4;
  response.detour = a.swimmer ? (hasRoom ? direction : -direction) : 0;
  response.away = a.x < b.x ? -1 : 1;
}

function allowedMove(actor, dx, dy, positions, index) {
  const x = clamp(actor.x + dx, actor.from, actor.to);
  const y = clamp(actor.y + dy, actor.low, actor.high);
  // Never move into another specimen. Two that already overlap, as after one was dropped onto the
  // other or in a tank too full to keep them apart, may still move, as long as they draw apart.
  const fits = (tx, ty) => positions.every((other, i) => {
    if (i === index) return true;
    const after = overlapDepth(actor, other.actor, tx, ty, other.x, other.y);
    return !after || after <= overlapDepth(actor, other.actor, actor.x, actor.y, other.x, other.y);
  });
  if (fits(x, y)) return { x, y };
  if (actor.swimmer && Math.abs(dy) > .001 && fits(actor.x, y)) return { x: actor.x, y };
  if (Math.abs(dx) > .001 && fits(x, actor.y)) return { x, y: actor.y };
  return { x: actor.x, y: actor.y };
}

// Specimens left covering one another, as when one walked over another to get at food, ease apart
// even while resting, each away from the others it covers, along whichever way they part sooner.
function partingStep(actors, index, delta) {
  const actor = actors[index];
  let dx = 0;
  let dy = 0;
  for (const [other, peer] of actors.entries()) {
    if (other === index) continue;
    const across = actor.halfWidth + peer.halfWidth + gap - Math.abs(actor.x - peer.x);
    const centers = actor.y + actor.height / 2 - (peer.y + peer.height / 2);
    const up = (actor.height + peer.height) / 2 + gap - Math.abs(centers);
    if (across <= 0 || up <= 0) continue;
    // A crab on the sand has little depth to give, so it steps aside.
    if (actor.swimmer && up < across) dy += Math.sign(centers) || (index < other ? -1 : 1);
    else dx += Math.sign(actor.x - peer.x) || (index < other ? -1 : 1);
  }
  return { dx: clamp(dx, -1, 1) * partingSpeed * delta, dy: clamp(dy, -1, 1) * partingSpeed * delta };
}

// A wish to move one way gives way to being pushed the other; otherwise the two add up.
function withParting(wish, push) {
  return push && Math.sign(wish) === -Math.sign(push) ? push : wish + push;
}

// settled marks those free to be eased apart: not held, hovered or going for food.
export function steerActors(actors, intents, delta, settled = actors.map(() => true)) {
  if (!delta) return actors.map(actor => ({ x: actor.x, y: actor.y, avoid: 0 }));
  const responses = actors.map(() => ({ level: 0, detour: 0, away: 0 }));
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i];
      const b = actors[j];
      const time = timeToMeet(a, b, intents[i], intents[j], delta);
      if (!Number.isFinite(time)) continue;
      const level = 1 - time / lookAhead;
      const side = a.y + a.height / 2 >= b.y + b.height / 2 ? 1 : -1;
      noteAvoidance(a, b, intents[i], intents[j], responses[i], level, side);
      noteAvoidance(b, a, intents[j], intents[i], responses[j], level, -side);
    }
  }

  const positions = actors.map(actor => ({ x: actor.x, y: actor.y, actor }));
  for (const [index, actor] of actors.entries()) {
    const intent = intents[index];
    const { level, detour, away } = responses[index];
    const targetDetour = detour * level * verticalDetourSpeed;
    actor.detourSpeed = (actor.detourSpeed ?? 0) + (targetDetour - (actor.detourSpeed ?? 0)) * (1 - Math.exp(-4 * delta));
    const push = settled[index] ? partingStep(actors, index, delta) : { dx: 0, dy: 0 };
    if (!canMove(intent) && !canMove(push)) continue;
    const dx = withParting(intent.dx * (1 - level * .78), push.dx);
    const dy = withParting(intent.dy * (1 - level * .45) + actor.detourSpeed * delta, push.dy);
    const move = allowedMove(actor, dx, dy, positions, index);
    const stalled = Math.abs(move.x - actor.x) + Math.abs(move.y - actor.y) < .25 * (Math.abs(intent.dx) + Math.abs(intent.dy));
    Object.assign(positions[index], move, {
      avoid: stalled || (!actor.swimmer && level > .78) ? away || -actor.heading : 0,
    });
  }
  return positions;
}
