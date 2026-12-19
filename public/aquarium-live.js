import { clamp, overlapDepth, placeActor, separation, steerActors } from './aquarium-spacing.js?v=d568d95e11d7';
import { normalizeDisplaySize, tankScale } from './display-size.js?v=9fdd7c8b0b82';
import { faceLeft } from './sprite-renderer.js?v=4be6cc5c2933';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=8fa279daabf8';

// Shrimp, and whatever else was given a head to lead with, swim; crabs and the rest walk.
export function swims(record) {
  const catalog = speciesCatalog[record.species];
  const details = record.details;
  const classification = [record.motionGroup, catalog?.group, ...(details?.taxonomy ?? [])].join(' ');
  const name = details?.name || catalog?.name || '';
  if (/게하목|집게하목|Brachyura|Anomura/i.test(classification) || /게(?:\s|$)/.test(name)) return false;
  return Boolean(record.headDirection && record.headDirection !== 'none' ||
    /생이|Caridea|새우|새뱅이|징거미|Atyidae|Palaemon|Macrobrachium|Neocaridina|Caridina|Paratya/i.test(
      [classification, name, details?.scientific ?? catalog?.scientific].join(' ')));
}

export function mountAquarium(aquarium, { isActive = () => true, specimenReturn, readOnly = false, photos, specimenHref } = {}) {
  const initialAspect = parseFloat(getComputedStyle(aquarium).getPropertyValue('--tank-aspect')) || 1.5;
  const tanks = Object.entries(tankNames).map(([key, name]) => ({
    key,
    name,
    scene: aquarium.querySelector('#tank-' + key),
    signature: null,
    records: [],
    actors: [],
    aspect: initialAspect,
  }));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Walkers keep to the sand, which runs from the front glass to about 14% up the tank.
  const sandFront = 3;
  const sandBack = 13.5;
  let frame = 0;
  let lastTime = 0;
  let feeding = null;

  function renderStock(stock) {
    for (const tank of tanks) {
      const records = stock[tank.key];
      const signature = records.map(record => record.id + ':' + (record.revision ?? '')).join(',');
      if (signature !== tank.signature) {
        tank.signature = signature;
        tank.records = records;
        layoutTank(tank);
      }
    }
    refreshMotion();
  }

  function specimenName(record) {
    return record.details?.name || record.details?.scientific || speciesCatalog[record.species]?.name || '등록 개체';
  }

  // Empty when there is none, or when it already stands as the name.
  function specimenScientific(record) {
    const scientific = record.details?.scientific || speciesCatalog[record.species]?.scientific || '';
    return scientific === specimenName(record) ? '' : scientific;
  }

  function specimenTag(record) {
    const tag = document.createElement('span');
    tag.className = 'creature-tag';
    tag.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'creature-tag-name';
    name.textContent = specimenName(record);
    name.classList.toggle('scientific-title', name.textContent === record.details?.scientific);
    tag.append(name);

    const scientific = record.details?.scientific || speciesCatalog[record.species]?.scientific;
    if (scientific && scientific !== name.textContent) {
      const subtitle = document.createElement('i');
      subtitle.className = 'creature-tag-scientific';
      subtitle.textContent = scientific;
      tag.append(subtitle);
    }
    return tag;
  }

  function randomBetween(min, max) {
    return min + (max - min) * Math.random();
  }

  function revealActor(actor, sprite, source, tank, baseWidth, displayScale) {
    sprite.src = source;
    return sprite.decode().then(() => {
      if (!actor.link.isConnected) return;
      const aspect = sprite.naturalWidth / sprite.naturalHeight;
      const width = Math.min(baseWidth * displayScale, 20 * displayScale * aspect);
      actor.halfWidth = width / 2 + .6;
      actor.heightInWidth = Math.min(baseWidth * displayScale / aspect, 20 * displayScale);
      actor.swayClearance = (actor.swimmer ? width * .14 : width * .045) + .7;
      updateActorHeight(actor, tank.aspect);
      placeActor(actor, tank.actors.filter(other => other.ready));
      setPosition(actor);
      actor.ready = true;
      actor.link.style.visibility = '';
      refreshMotion();
    }).catch(() => {
      if (actor.link.isConnected) actor.link.style.visibility = '';
    });
  }

  function layoutTank(tank) {
    const { records, scene, key } = tank;
    const count = records.length;
    const columns = count >= 10 ? Math.min(6, Math.ceil(count / 2)) : count >= 5 ? 3 : 2;
    const rows = Math.ceil(count / columns);
    const scale = tankScale;
    const freshwater = key === 'freshwater';
    const sceneStyle = getComputedStyle(scene);
    const baseHeight = parseFloat(sceneStyle.getPropertyValue('--specimen-baseline'));
    const baseWidth = parseFloat(sceneStyle.getPropertyValue('--specimen-size'));
    const rowHeight = Math.min((freshwater ? 15 : 23) * scale, 40 / Math.max(1, rows - 1));

    scene.querySelectorAll('.creature-link').forEach(link => link.remove());
    tank.actors = records.map((record, index) => {
      const row = Math.floor(index / columns);
      const columnsInRow = Math.min(columns, count - row * columns);
      const column = index % columns;
      const cell = 88 / columnsInRow;
      const center = 6 + (column + .5) * cell;
      const head = record.headDirection;
      const swimmer = swims(record);
      const displayScale = scale * normalizeDisplaySize(record.displaySize) / 100;
      const edge = baseWidth * displayScale / 2 + 3;
      const from = edge;
      const to = 100 - edge;
      const low = swimmer ? 10 : sandFront;
      const high = swimmer ? Math.min(83, 94 - 30 * displayScale) : sandBack;
      const x = clamp(center + randomBetween(-cell / 5, cell / 5), from, to);
      const y = swimmer ? clamp(baseHeight + row * rowHeight + randomBetween(0, 4), low, high) : randomBetween(low, high);
      const heading = x < 50 ? 1 : -1;
      const opensPhotos = photos?.hasPhotos(record);
      const passive = readOnly && !specimenHref;
      const link = document.createElement(opensPhotos ? 'button' : passive ? 'span' : 'a');
      link.style.visibility = 'hidden';
      link.className = 'creature-link';
      if (opensPhotos) {
        link.type = 'button';
        link.setAttribute('aria-haspopup', 'dialog');
        link.title = specimenName(record) + ' 사진 보기';
        link.setAttribute('aria-label', link.title);
        link.addEventListener('click', () => photos.show(record, key));
      } else if (passive) {
        link.setAttribute('role', 'img');
        link.setAttribute('aria-label', specimenName(record));
      } else {
        link.setAttribute('aria-label', specimenName(record) + ' 상세 보기');
        if (specimenHref) {
          link.href = specimenHref(record, key);
        } else {
          const params = new URLSearchParams({ from: key, id: record.id });
          if (specimenReturn) params.set('return', specimenReturn);
          link.href = 'specimen.html?' + params;
        }
      }
      link.style.setProperty('--actor-x', x + '%');
      if (swimmer) link.style.setProperty('--actor-turn', heading > 0 ? '180deg' : '0deg');
      link.style.setProperty('--actor-bottom', y + '%');
      link.style.setProperty('--preview-scale', displayScale);
      const sprite = document.createElement('img');
      sprite.className = 'creature';
      sprite.toggleAttribute('data-sprite-photo', ['photo', 'outline', 'illustration'].includes(record.spriteMode));
      sprite.alt = '';
      sprite.draggable = false;
      link.draggable = false;
      link.append(sprite, specimenTag(record));
      scene.append(link);
      const actor = {
        id: record.id, link, swimmer, x, y, from, to, low, high, ceiling: high,
        speed: swimmer ? randomBetween(4, 6.3) : randomBetween(1.1, 1.85),
        rhythm: swimmer ? randomBetween(1.6, 2.5) : randomBetween(1.9, 2.8),
        pause: swimmer ? randomBetween(1, 2.4) : randomBetween(1.5, 3.2),
        phase: randomBetween(0, Math.PI * 2),
        tilt: 0,
        heading,
        duration: randomBetween(.45, 2.4),
        elapsed: 0,
        blocked: 0,
        moving: false,
        ready: false,
      };
      const direction = swimmer ? head : null;
      faceLeft(record.sprite, direction).catch(() => record.sprite).then(source =>
        revealActor(actor, sprite, source, tank, baseWidth, displayScale));
      return actor;
    });
  }

  function updateActorHeight(actor, aspect) {
    actor.height = actor.heightInWidth * aspect + actor.swayClearance;
    if (actor.swimmer) {
      actor.high = clamp(100 - actor.height - 3, actor.low, actor.ceiling);
      actor.y = Math.min(actor.y, actor.high);
    }
  }

  function visibleTanks() {
    return isActive() ? tanks.filter(tank => !tank.scene.hidden) : [];
  }

  function syncSceneAspects() {
    for (const tank of visibleTanks()) {
      const { width, height } = tank.scene.getBoundingClientRect();
      if (!height || Math.abs(width / height - tank.aspect) < .005) continue;
      tank.aspect = width / height;
      const ready = tank.actors.filter(actor => actor.ready);
      for (const actor of ready) updateActorHeight(actor, tank.aspect);
      for (const actor of ready) {
        placeActor(actor, ready.filter(other => other !== actor));
        setPosition(actor);
      }
    }
  }

  function refreshMotion() {
    const shouldMove = !document.hidden && aquarium.dataset.motion === 'on' &&
      (Boolean(feeding) || visibleTanks().some(tank => tank.actors.some(actor => actor.ready)));
    if (!shouldMove) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
    } else if (!frame) {
      frame = requestAnimationFrame(tick);
    }
  }

  function syncMotion() {
    aquarium.dataset.motion = reducedMotion.matches ? 'off' : 'on';
    refreshMotion();
  }

  function candidateDestination(actor, aspect) {
    if (Math.random() < (actor.swimmer ? .22 : .2)) {
      return { x: randomBetween(actor.from, actor.to), y: randomBetween(actor.low, actor.high) };
    }
    let side = Math.random() < .62 ? actor.heading : -actor.heading;
    let room = side < 0 ? actor.x - actor.from : actor.to - actor.x;
    if (room < 4) {
      side *= -1;
      room = side < 0 ? actor.x - actor.from : actor.to - actor.x;
    }
    if (actor.swimmer) {
      // A shrimp swims level now and then, but mostly on a slant, climbing or sinking as it goes.
      const run = randomBetween(Math.min(4, room), Math.min(24, room));
      const slant = Math.random() < .3 ? randomBetween(-8, 8) : (Math.random() < .5 ? 1 : -1) * randomBetween(20, 42);
      const rise = Math.tan(slant * Math.PI / 180) * run * aspect;
      // Turn back from the floor or the surface rather than flatten out against it.
      const y = actor.y + rise > actor.high || actor.y + rise < actor.low ? actor.y - rise : actor.y + rise;
      return { x: actor.x + side * run, y: clamp(y, actor.low, actor.high) };
    }
    return {
      x: actor.x + side * randomBetween(Math.min(3, room), Math.min(18, room)),
      // Now and then a walker also crosses the sand toward the front glass or the back.
      y: Math.random() < .35
        ? randomBetween(actor.low, actor.high)
        : randomBetween(Math.max(actor.low, actor.y - 2.4), Math.min(actor.high, actor.y + 2.4)),
    };
  }

  // Of a few places it might go, a specimen heads for the one with the most room around it, counting
  // where the others are and where they are heading. Plenty of room counts the same everywhere, so
  // in a sparse tank the choice stays a free one.
  function wanderingDestination(actor, aspect, others) {
    let best;
    for (let attempt = 0; attempt < 6; attempt++) {
      const place = candidateDestination(actor, aspect);
      let room = Infinity;
      for (const other of others) {
        room = Math.min(room, separation(actor, other, place.x, place.y, other.x, other.y, aspect));
        if (other.moving) room = Math.min(room, separation(actor, other, place.x, place.y, other.targetX, other.targetY, aspect));
      }
      const score = Math.min(room, 5) + Math.random() * .8;
      if (!best || score > best.score) best = { ...place, score };
    }
    return best;
  }

  function beginNextPhase(actor, aspect, others = []) {
    actor.elapsed = 0;
    actor.moving = !actor.moving;
    if (!actor.moving) {
      const rest = actor.pause * randomBetween(.35, 1.5);
      const linger = !actor.swimmer && Math.random() < .26 ? randomBetween(.7, 1.6) : 0;
      actor.duration = actor.retreat ? randomBetween(.85, 1.55) : rest + linger;
      return;
    }
    actor.startX = actor.x;
    actor.startY = actor.y;
    if (actor.retreat) {
      actor.targetX = clamp(actor.x + actor.retreat * randomBetween(6, 13), actor.from, actor.to);
      actor.targetY = actor.swimmer
        ? randomBetween(Math.max(actor.low, actor.y - 9), Math.min(actor.high, actor.y + 9))
        : actor.y;
      actor.retreat = 0;
    } else {
      const destination = wanderingDestination(actor, aspect, others);
      actor.targetX = destination.x;
      actor.targetY = actor.usualLow === undefined
        ? destination.y
        : randomBetween(actor.usualLow + 2, Math.max(actor.usualLow + 2, Math.min(actor.high, actor.usualLow + 14)));
    }
    const dx = actor.targetX - actor.startX;
    if (Math.abs(dx) > .85) {
      actor.heading = Math.sign(dx);
      if (actor.swimmer) actor.link.style.setProperty('--actor-turn', actor.heading > 0 ? '180deg' : '0deg');
    }
    const rise = (actor.startY - actor.targetY) / aspect;
    const slope = rise / Math.max(1, Math.abs(dx));
    // A swimming shrimp leans into its climb or dive, but never stands on its tail.
    actor.pitch = actor.swimmer ? clamp(Math.atan(slope) * 180 / Math.PI * actor.heading, -30, 30) : 0;
    const distance = Math.hypot(dx, rise);
    // The quintic easing reaches 1.875 times the average speed in mid-flight.
    actor.duration = Math.max(2.4, 1.875 * distance / (actor.speed * randomBetween(.9, 1.1)));
  }

  function easedProgress(actor, elapsed) {
    const t = Math.min(1, elapsed / actor.duration);
    return t * t * t * (10 + t * (-15 + 6 * t));
  }

  function intendedStep(actor, delta) {
    if (!actor.moving) return { dx: 0, dy: 0 };
    const progress = easedProgress(actor, actor.elapsed + delta) - easedProgress(actor, actor.elapsed);
    return { dx: (actor.targetX - actor.startX) * progress, dy: (actor.targetY - actor.startY) * progress };
  }

  function tick(time) {
    frame = 0;
    const delta = lastTime ? Math.min(.07, (time - lastTime) / 1000) : 0;
    lastTime = time;
    if (feeding && !visibleTanks().includes(feeding.tank)) endFeeding();
    for (const tank of visibleTanks()) {
      const actors = tank.actors.filter(actor => actor.ready);
      const frozen = actors.map(actor => actor.dragging || actor.link.matches(':hover, :focus-visible'));
      if (feeding?.tank === tank) tendFood(tank, actors, frozen, delta);
      // A specimen going for food or eating it keeps to that, and the rest give way around it.
      const settled = actors.map((actor, i) => !frozen[i] && !actor.food);
      const intents = actors.map((actor, i) => intendedStep(actor, settled[i] ? delta : 0));
      const positions = steerActors(actors, intents, delta, settled);
      for (const [index, actor] of actors.entries()) {
        if (frozen[index]) continue;
        if (actor.food) feedOn(actor, delta, tank.aspect);
        else move(actor, positions[index], delta, tank.aspect, actors);
      }
    }
    refreshMotion();
  }

  function setPosition(actor) {
    actor.link.style.setProperty('--actor-x', actor.x.toFixed(3) + '%');
    actor.link.style.setProperty('--actor-bottom', actor.y.toFixed(3) + '%');
    const tagSide = actor.y + actor.height > 74 ? 'below' : 'above';
    const tagAlign = actor.x < 33 ? 'start' : actor.x > 67 ? 'end' : 'center';
    if (actor.link.dataset.tagSide !== tagSide) actor.link.dataset.tagSide = tagSide;
    if (actor.link.dataset.tagAlign !== tagAlign) actor.link.dataset.tagAlign = tagAlign;
    // Whatever stands nearer the front glass is drawn over what is behind it.
    const depth = String(1 + Math.round((100 - actor.y) * 2));
    if (actor.link.style.getPropertyValue('--actor-depth') !== depth) actor.link.style.setProperty('--actor-depth', depth);
  }

  function move(actor, position, delta, aspect, actors) {
    actor.x = position.x;
    actor.y = position.y;
    actor.elapsed += delta;
    actor.blocked = position.avoid ? actor.blocked + delta : Math.max(0, actor.blocked - delta * 2);
    if (actor.blocked > 1.1) {
      let direction = position.avoid;
      const space = direction < 0 ? actor.x - actor.from : actor.to - actor.x;
      if (space < 4) direction *= -1;
      actor.retreat = direction;
      actor.elapsed = actor.duration;
      actor.blocked = 0;
    }

    if (actor.usualLow !== undefined && actor.y >= actor.usualLow) {
      actor.low = actor.usualLow;
      delete actor.usualLow;
    }
    actor.phase = (actor.phase + delta * actor.rhythm) % (Math.PI * 2);
    const gait = Math.sin(actor.phase);
    const progress = Math.min(1, actor.elapsed / actor.duration);
    const envelope = actor.moving ? Math.sin(progress * Math.PI) ** 2 : 0;
    const bank = envelope * ((actor.pitch ?? 0) + gait * (actor.swimmer ? .48 : .28));
    actor.tilt += (bank - actor.tilt) * (1 - Math.exp(-5 * delta));
    const lift = gait * (actor.swimmer ? .19 + .36 * envelope : .16 * envelope);
    setPosition(actor);
    actor.link.style.setProperty('--actor-step', (-lift).toFixed(2) + 'px');
    actor.link.style.setProperty('--actor-sway', actor.tilt.toFixed(2) + 'deg');
    if (actor.elapsed >= actor.duration) beginNextPhase(actor, aspect, actors.filter(other => other !== actor));
  }

  // Feeding: pellets are scattered from the top right of the tank and sink. Shrimp swim up to them,
  // crabs walk over once a pellet has come down near the sand, and each nibbles its pellet away.
  // Pellets nobody takes lie on the sand a while and then go.
  const pelletCount = 5;
  const eatingTime = 1.3;
  const leftoverTime = 14;

  function feed() {
    const tank = visibleTanks()[0];
    if (feeding || !tank) return null;
    const moving = aquarium.dataset.motion === 'on';
    // Each pellet takes its own share of the fan, in no particular order, so they spread evenly.
    const shares = Array.from({ length: pelletCount }, (_, index) => (index + Math.random()) / pelletCount)
      .sort(() => Math.random() - .5);
    const pellets = shares.map(share => {
      const element = document.createElement('span');
      element.className = 'food-pellet';
      element.setAttribute('aria-hidden', 'true');
      tank.scene.append(element);
      const pellet = {
        element,
        x: randomBetween(86, 92),
        y: 95,
        // Flung out across the water, from just right of where they fall to more than a third of the
        // tank away, then slowed by it.
        vx: 16 - share * 92,
        vy: randomBetween(-8, 28),
        sink: randomBetween(4.5, 7.5),
        wobble: randomBetween(0, Math.PI * 2),
        floor: randomBetween(sandFront + 1, sandBack - 1),
        settled: 0,
        eater: null,
        left: 1,
      };
      if (!moving) {
        pellet.x = randomBetween(52, 92);
        pellet.y = pellet.floor;
      }
      placePellet(pellet);
      return pellet;
    });
    const done = Promise.withResolvers();
    for (const actor of tank.actors) actor.fed = 0;
    feeding = { tank, pellets, done };
    if (!moving) {
      // Without motion nobody comes to eat, so the pellets are only shown, and go after a moment.
      feeding.timer = setTimeout(endFeeding, 2600);
    }
    refreshMotion();
    return done.promise;
  }

  function placePellet(pellet) {
    pellet.element.style.setProperty('--food-x', pellet.x.toFixed(3) + '%');
    pellet.element.style.setProperty('--food-bottom', pellet.y.toFixed(3) + '%');
    pellet.element.style.setProperty('--food-left', pellet.left.toFixed(3));
    pellet.element.style.setProperty('--food-depth', String(1 + Math.round((100 - pellet.y) * 2)));
  }

  function endFeeding() {
    if (!feeding) return;
    clearTimeout(feeding.timer);
    for (const pellet of feeding.pellets) {
      pellet.element.remove();
      if (pellet.eater) letFoodGo(pellet.eater);
    }
    const { done } = feeding;
    feeding = null;
    done.resolve();
    refreshMotion();
  }

  function letFoodGo(actor, eaten = false) {
    // A pellet it never got to eat still leaves it hungry.
    if (actor.food && !eaten) actor.fed -= 1;
    if (actor.food) actor.food.eater = null;
    actor.food = null;
    actor.eating = 0;
    // It rests a moment where it is, then wanders on as before.
    actor.moving = false;
    actor.elapsed = 0;
    actor.duration = randomBetween(.6, 1.4);
    actor.pitch = 0;
    actor.link.classList.remove('eating');
    // A shrimp that came down to the sand for a pellet swims back up into its usual water first.
    if (actor.swimmer && actor.y < actor.low) {
      actor.usualLow ??= actor.low;
      actor.low = actor.y;
    }
  }

  // Where a specimen has to be to eat a pellet: a shrimp brings its head to it, and a crab stands just
  // behind it, so the pellet stays in sight at its front.
  function feedingSpot(actor, pellet) {
    if (!actor.swimmer) {
      const x = pellet.x - (actor.foodSide ?? 0) * actor.halfWidth;
      return { x: clamp(x, actor.from, actor.to), y: clamp(pellet.y + .8, actor.low, actor.high) };
    }
    return {
      x: clamp(pellet.x - actor.heading * actor.halfWidth * .72, actor.from, actor.to),
      y: clamp(pellet.y - actor.height * .42, 1, actor.high),
    };
  }

  // A crab keeps the pellet somewhere under its front, more to one side if another crab sits by it,
  // so it does not climb onto that one to eat.
  function clearSide(actor, pellet, actors) {
    let best;
    for (const side of [0, -.55, .55]) {
      const x = clamp(pellet.x - side * actor.halfWidth, actor.from, actor.to);
      const y = clamp(pellet.y + .8, actor.low, actor.high);
      const crowding = actors.reduce((sum, other) => other === actor || other.swimmer ? sum
        : sum + overlapDepth(actor, other, x, y, other.x, other.y), 0);
      if (!best || crowding < best.crowding - .01) best = { side, crowding };
    }
    return best.side;
  }

  function tendFood(tank, actors, frozen, delta) {
    const { aspect } = tank;
    for (const pellet of feeding.pellets) {
      if (pellet.left <= 0) continue;
      if (!pellet.settled && !pellet.eater?.eating) {
        pellet.wobble += delta * 3;
        pellet.vx *= Math.exp(-1.6 * delta);
        pellet.vy += (pellet.sink - pellet.vy) * (1 - Math.exp(-1.4 * delta));
        pellet.x = clamp(pellet.x + (pellet.vx + Math.sin(pellet.wobble) * .9) * delta, 4, 95);
        pellet.y = Math.max(pellet.floor, pellet.y - pellet.vy * delta);
        if (pellet.y <= pellet.floor) pellet.settled = .001;
      } else if (pellet.settled) {
        pellet.settled += delta;
        // Left on the sand long enough, it dissolves away.
        if (pellet.settled > leftoverTime && !pellet.eater) pellet.left = Math.max(0, pellet.left - delta);
      }
      if (pellet.eater?.dragging) letFoodGo(pellet.eater);
      if (!pellet.eater) {
        // Every specimen gets one pellet before any gets a second. Shrimp are quick and take theirs on
        // the way down, so as many pellets as there are crabs still to eat are left to sink for them.
        const everyoneFed = actors.every(actor => actor.fed > 0);
        const hungryCrabs = actors.filter(actor => !actor.swimmer && !actor.fed).length;
        const free = feeding.pellets.filter(item => item.left > 0 && !item.eater).length;
        let nearest;
        for (const [index, actor] of actors.entries()) {
          if (frozen[index] || actor.food) continue;
          if (actor.fed && !everyoneFed) continue;
          if (actor.swimmer && !everyoneFed && free <= hungryCrabs) continue;
          // A crab waits for a pellet to come down to the sand before it goes for it.
          if (!actor.swimmer && pellet.y > sandBack + 14) continue;
          const spot = feedingSpot(actor, pellet);
          const distance = Math.hypot(spot.x - actor.x, (spot.y - actor.y) / aspect);
          if (!nearest || distance < nearest.distance) nearest = { actor, distance };
        }
        if (nearest) {
          if (!nearest.actor.swimmer) nearest.actor.foodSide = clearSide(nearest.actor, pellet, actors);
          pellet.eater = nearest.actor;
          nearest.actor.food = pellet;
          nearest.actor.eating = 0;
          nearest.actor.fed += 1;
        }
      }
      placePellet(pellet);
      if (pellet.left <= 0) {
        pellet.element.remove();
        if (pellet.eater) letFoodGo(pellet.eater);
      }
    }
    if (feeding.pellets.every(pellet => pellet.left <= 0)) endFeeding();
  }

  function feedOn(actor, delta, aspect) {
    const pellet = actor.food;
    actor.phase = (actor.phase + delta * actor.rhythm * 1.5) % (Math.PI * 2);
    if (actor.eating) {
      // Nibbling: a quick nod over the pellet as it gets smaller.
      actor.eating += delta;
      const nod = Math.sin(actor.eating * 19);
      actor.tilt += ((actor.swimmer ? 8 * actor.heading : 0) + nod * (actor.swimmer ? 5 : 2.5) - actor.tilt) * (1 - Math.exp(-14 * delta));
      actor.link.style.setProperty('--actor-step', (actor.swimmer ? nod * .6 : -Math.abs(nod) * 1.3).toFixed(2) + 'px');
      actor.link.style.setProperty('--actor-sway', actor.tilt.toFixed(2) + 'deg');
      pellet.left = Math.max(0, 1 - actor.eating / eatingTime);
      if (actor.eating >= eatingTime) {
        pellet.left = 0;
        pellet.eater = null;
        pellet.element.remove();
        letFoodGo(actor, true);
      }
      return;
    }
    // It turns toward the pellet by where the pellet lies from its middle, not from the spot it is
    // making for, which itself moves to whichever side its head is on.
    const ahead = pellet.x - actor.x;
    if (Math.abs(ahead) > (actor.swimmer ? actor.halfWidth * .3 : .6)) {
      const heading = Math.sign(ahead);
      if (heading !== actor.heading) {
        actor.heading = heading;
        if (actor.swimmer) actor.link.style.setProperty('--actor-turn', heading > 0 ? '180deg' : '0deg');
      }
    }
    const spot = feedingSpot(actor, pellet);
    const dx = spot.x - actor.x;
    const dy = spot.y - actor.y;
    const distance = Math.hypot(dx, dy / aspect);
    // A crab can only eat what has reached the sand; a shrimp takes it as it sinks.
    if (distance < .7 && (actor.swimmer || pellet.settled)) {
      actor.eating = .001;
      actor.link.classList.add('eating');
      return;
    }
    // Food makes them hurry; a crab, slow on its own, scuttles across the sand for it.
    const speed = actor.speed * (actor.swimmer ? 1.5 : 3.4);
    const step = Math.min(1, speed * delta / Math.max(distance, .001));
    actor.x += dx * step;
    actor.y += dy * step;
    const gait = Math.sin(actor.phase);
    const pitch = actor.swimmer ? clamp(Math.atan2(-dy / aspect, Math.abs(dx) + .5) * 180 / Math.PI * actor.heading, -30, 30) : 0;
    actor.tilt += (pitch + gait * (actor.swimmer ? .48 : .28) - actor.tilt) * (1 - Math.exp(-5 * delta));
    setPosition(actor);
    actor.link.style.setProperty('--actor-step', (-gait * (actor.swimmer ? .45 : .16)).toFixed(2) + 'px');
    actor.link.style.setProperty('--actor-sway', actor.tilt.toFixed(2) + 'deg');
  }

  function refresh() {
    lastTime = 0;
    syncSceneAspects();
    refreshMotion();
  }

  // Pressing and holding a specimen picks it up, to move it off one it covers or anywhere else in its
  // tank. A quick tap still opens it. A finger that starts to move scrolls the page as usual, but a
  // mouse has no page to scroll, so with a mouse a press that moves picks the specimen up at once.
  const holdDelay = 420;
  const holdSlop = 8;
  let hold = null;

  function pointerPlace(tank, event) {
    const box = tank.scene.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width * 100, y: (box.bottom - event.clientY) / box.height * 100 };
  }

  function pickUp(event) {
    const { actor, tank } = hold;
    hold.dragging = true;
    actor.dragging = true;
    actor.link.classList.add('dragging');
    const place = pointerPlace(tank, event);
    hold.offsetX = actor.x - place.x;
    hold.offsetY = actor.y - place.y;
    navigator.vibrate?.(12);
  }

  function letGo() {
    if (!hold) return;
    clearTimeout(hold.timer);
    const { actor, dragging } = hold;
    hold = null;
    if (!dragging) return;
    actor.dragging = false;
    actor.link.classList.remove('dragging');
    // It settles where it was put down, rests a moment, then carries on from there.
    actor.moving = true;
    actor.retreat = 0;
    actor.blocked = 0;
    actor.detourSpeed = 0;
    actor.elapsed = actor.duration;
    // The press that picked it up is not also a tap on it.
    const swallow = event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    actor.link.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => actor.link.removeEventListener('click', swallow, { capture: true }), 400);
    refreshMotion();
  }

  for (const tank of tanks) {
    tank.scene.addEventListener('pointerdown', event => {
      const link = event.target.closest?.('.creature-link');
      const actor = link && tank.actors.find(item => item.link === link);
      if (!actor?.ready || hold || event.button > 0) return;
      hold = {
        actor, tank, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dragging: false,
        mouse: event.pointerType === 'mouse',
      };
      hold.timer = setTimeout(() => pickUp(hold.last ?? event), holdDelay);
    });
  }
  window.addEventListener('pointermove', event => {
    if (!hold || event.pointerId !== hold.pointerId) return;
    hold.last = event;
    if (!hold.dragging) {
      if (Math.hypot(event.clientX - hold.startX, event.clientY - hold.startY) <= holdSlop) return;
      clearTimeout(hold.timer);
      if (!hold.mouse) {
        hold = null;
        return;
      }
      // Taken by the point first pressed, so it does not jump to catch up with the mouse.
      pickUp({ clientX: hold.startX, clientY: hold.startY });
    }
    event.preventDefault();
    const { actor, tank } = hold;
    const place = pointerPlace(tank, event);
    actor.x = clamp(place.x + hold.offsetX, actor.from, actor.to);
    actor.y = clamp(place.y + hold.offsetY, actor.low, actor.high);
    setPosition(actor);
  }, { passive: false });
  window.addEventListener('pointerup', event => {
    if (hold && event.pointerId === hold.pointerId) letGo();
  });
  window.addEventListener('pointercancel', event => {
    if (hold && event.pointerId === hold.pointerId) letGo();
  });
  // Once a specimen is picked up, the finger moves it and not the page. Until then the page is free to
  // scroll, which is why this is not left to touch-action.
  window.addEventListener('touchmove', event => {
    if (hold?.dragging) event.preventDefault();
  }, { passive: false });
  // A long touch would otherwise open the browser's menu for the link.
  aquarium.addEventListener('contextmenu', event => {
    if (hold && event.target.closest?.('.creature-link')) event.preventDefault();
  });

  const sizes = new ResizeObserver(syncSceneAspects);
  for (const tank of tanks) sizes.observe(tank.scene);
  syncMotion();
  reducedMotion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', refreshMotion);
  return { tanks, renderStock, refresh, specimenName, specimenScientific, feed };
}
