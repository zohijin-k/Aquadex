import { clamp, placeActor, steerActors } from './aquarium-spacing.js?v=9f36b8d0b834';
import { normalizeDisplaySize, populationScale } from './display-size.js?v=3b5f6a53fcea';
import { faceLeft } from './sprite-renderer.js?v=6fe578144ecf';
import { speciesCatalog, tankNames } from './specimen-catalog.js?v=d74577760815';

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
  let frame = 0;
  let lastTime = 0;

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

  function specimenTag(record) {
    const tag = document.createElement('span');
    tag.className = 'creature-tag';
    tag.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'creature-tag-name';
    name.textContent = specimenName(record);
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

  function swims(record) {
    const catalog = speciesCatalog[record.species];
    const details = record.details;
    const classification = [record.motionGroup, catalog?.group, ...(details?.taxonomy ?? [])].join(' ');
    const name = details?.name || catalog?.name || '';
    if (/게하목|집게하목|Brachyura|Anomura/i.test(classification) || /게(?:\s|$)/.test(name)) return false;
    return Boolean(record.headDirection && record.headDirection !== 'none' ||
      /생이하목|Caridea|새우|새뱅이|Palaemon|Neocaridina|Caridina/i.test(
        [classification, name, details?.scientific ?? catalog?.scientific].join(' ')));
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
    const scale = populationScale(count);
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
      const low = swimmer ? 10 : 9.5;
      const high = swimmer ? Math.min(83, 94 - 30 * displayScale) : 13.5;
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
      visibleTanks().some(tank => tank.actors.some(actor => actor.ready));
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

  function wanderingDestination(actor) {
    if (Math.random() < (actor.swimmer ? .3 : .24)) {
      return { x: randomBetween(actor.from, actor.to), y: randomBetween(actor.low, actor.high) };
    }
    if (actor.swimmer) {
      return {
        x: randomBetween(Math.max(actor.from, actor.x - 20), Math.min(actor.to, actor.x + 20)),
        y: randomBetween(Math.max(actor.low, actor.y - 11), Math.min(actor.high, actor.y + 11)),
      };
    }

    let side = Math.random() < .62 ? actor.heading : -actor.heading;
    let room = side < 0 ? actor.x - actor.from : actor.to - actor.x;
    if (room < 4) {
      side *= -1;
      room = side < 0 ? actor.x - actor.from : actor.to - actor.x;
    }
    return {
      x: actor.x + side * randomBetween(Math.min(3, room), Math.min(18, room)),
      y: randomBetween(Math.max(actor.low, actor.y - 2.4), Math.min(actor.high, actor.y + 2.4)),
    };
  }

  function beginNextPhase(actor, aspect) {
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
      const destination = wanderingDestination(actor);
      actor.targetX = destination.x;
      actor.targetY = destination.y;
    }
    const dx = actor.targetX - actor.startX;
    if (Math.abs(dx) > .85) {
      actor.heading = Math.sign(dx);
      if (actor.swimmer) actor.link.style.setProperty('--actor-turn', actor.heading > 0 ? '180deg' : '0deg');
    }
    const rise = (actor.startY - actor.targetY) / aspect;
    const slope = rise / Math.max(1, Math.abs(dx));
    actor.pitch = actor.swimmer ? clamp(Math.atan(slope) * 180 / Math.PI * actor.heading, -4, 4) : 0;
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
    for (const tank of visibleTanks()) {
      const actors = tank.actors.filter(actor => actor.ready);
      const frozen = actors.map(actor => actor.link.matches(':hover, :focus-visible'));
      const intents = actors.map((actor, i) => intendedStep(actor, frozen[i] ? 0 : delta));
      const positions = steerActors(actors, intents, delta);
      for (const [index, actor] of actors.entries()) {
        if (!frozen[index]) move(actor, positions[index], delta, tank.aspect);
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
  }

  function move(actor, position, delta, aspect) {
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
    if (actor.elapsed >= actor.duration) beginNextPhase(actor, aspect);
  }

  function refresh() {
    lastTime = 0;
    syncSceneAspects();
    refreshMotion();
  }

  const sizes = new ResizeObserver(syncSceneAspects);
  for (const tank of tanks) sizes.observe(tank.scene);
  syncMotion();
  reducedMotion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', refreshMotion);
  return { tanks, renderStock, refresh, specimenName };
}
