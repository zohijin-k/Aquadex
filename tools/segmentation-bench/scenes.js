// Synthetic specimen photos whose true outline is known, because the outline is drawn, not guessed.
// Each scene is a shrimp-like body with legs and two feelers on a backdrop chosen to stress one cause of
// failure. `truth` is the specimen's mask, `thin` the legs and feelers alone (body excluded), `feeler`
// the 1.5 px feelers alone. A pixel belongs to a mask when the drawn shape covers at least half of it.
export const width = 960;
export const height = 640;

function random(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// The specimen as paths, so it can be painted in colour on the photo and in white on the masks.
function body(context) {
  context.beginPath();
  context.ellipse(470, 320, 175, 58, -0.06, 0, Math.PI * 2);
  context.moveTo(630, 300);
  context.lineTo(735, 255);
  context.lineTo(745, 380);
  context.closePath();
  context.moveTo(310, 300);
  context.lineTo(250, 312);
  context.lineTo(312, 326);
  context.closePath();
}

function legs(context) {
  context.beginPath();
  for (let leg = 0; leg < 5; leg++) {
    const x = 380 + leg * 45;
    context.moveTo(x, 360);
    context.quadraticCurveTo(x - 10, 420, x - 35 + leg * 4, 470);
  }
}

// Feelers are drawn 1.5 px wide, as thin as they come out of a 960 px photo.
function feelers(context) {
  context.beginPath();
  context.moveTo(300, 305);
  context.quadraticCurveTo(160, 230, 40, 150);
  context.moveTo(300, 315);
  context.quadraticCurveTo(170, 330, 45, 430);
}

function strokeLimbs(context) {
  context.lineCap = 'round';
  context.lineWidth = 4;
  legs(context);
  context.stroke();
  context.lineWidth = 1.5;
  feelers(context);
  context.stroke();
}

function paintSpecimen(context, { fill, alpha = 1, rim }) {
  context.save();
  context.globalAlpha = alpha;
  context.fillStyle = fill;
  context.strokeStyle = fill;
  body(context);
  context.fill();
  strokeLimbs(context);
  context.globalAlpha = 1;
  if (rim) {
    context.strokeStyle = rim;
    context.lineWidth = 2;
    body(context);
    context.stroke();
  }
  context.restore();
}

function maskOf(draw) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.strokeStyle = '#fff';
  draw(context);
  const data = context.getImageData(0, 0, width, height).data;
  return Uint8Array.from({ length: width * height }, (_, index) => Number(data[index * 4 + 3] >= 128));
}

const truth = maskOf(context => {
  body(context);
  context.fill();
  strokeLimbs(context);
});
const bodyOnly = maskOf(context => {
  body(context);
  context.fill();
});
const thin = Uint8Array.from(truth, (value, index) => Number(value && !bodyOnly[index]));
const feelerOnly = maskOf(context => {
  context.lineCap = 'round';
  context.lineWidth = 1.5;
  feelers(context);
  context.stroke();
});
const feeler = Uint8Array.from(feelerOnly, (value, index) => Number(value && !bodyOnly[index]));

const shell = '#c4683c';
export const scenes = {
  // A plain dark backdrop: the product separates it by colour at once, then refines with the model.
  'black': { cause: '단색 검은 배경', backdrop: '#0b0b0b', specimen: { fill: shell } },
  'white': { cause: '단색 밝은 배경', backdrop: '#f3f1ec', specimen: { fill: shell } },
  'low-contrast': { cause: '저대비(배경과 비슷한 색)', backdrop: '#7d7a74', specimen: { fill: '#8d8073' } },
  'vignette': { cause: '조명 불균일(가장자리가 어두움)', backdrop: 'vignette', specimen: { fill: shell } },
  'sand': { cause: '질감 있는 배경(모래·자갈)', backdrop: 'sand', specimen: { fill: shell } },
  'busy': { cause: '복잡한 배경(여러 물체)', backdrop: 'busy', specimen: { fill: shell } },
  'ruler': { cause: '자·축척 막대가 함께 찍힘', backdrop: '#f3f1ec', props: 'ruler', specimen: { fill: shell } },
  'shadow': { cause: '그림자', backdrop: '#f3f1ec', props: 'shadow', specimen: { fill: shell } },
  'glass-on-white': { cause: '반투명 표본(밝은 배경)', backdrop: '#f3f1ec', specimen: { fill: '#9a8a7a', alpha: .35 } },
  'glass-on-black': { cause: '반투명 표본(검은 배경)', backdrop: '#0b0b0b', specimen: { fill: '#b8b0a8', alpha: .3, rim: '#d8d0c8' } },
  'glare': { cause: '반사광(하이라이트가 배경색과 같음)', backdrop: '#f3f1ec', props: 'glare', specimen: { fill: shell } },
};

export function makeScene(name) {
  const scene = scenes[name];
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const next = random(name.length * 7919 + 17);
  if (scene.backdrop === 'vignette') {
    const gradient = context.createRadialGradient(480, 320, 60, 480, 320, 620);
    gradient.addColorStop(0, '#ece8de');
    gradient.addColorStop(1, '#6f6c66');
    context.fillStyle = gradient;
  } else if (scene.backdrop === 'sand' || scene.backdrop === 'busy') {
    context.fillStyle = '#c9b48a';
  } else {
    context.fillStyle = scene.backdrop;
  }
  context.fillRect(0, 0, width, height);
  if (scene.backdrop === 'sand') {
    const image = context.getImageData(0, 0, width, height);
    for (let offset = 0; offset < image.data.length; offset += 4) {
      const grain = (next() - .5) * 60;
      for (let channel = 0; channel < 3; channel++) image.data[offset + channel] += grain;
    }
    context.putImageData(image, 0, 0);
    for (let pebble = 0; pebble < 220; pebble++) {
      context.fillStyle = `hsl(${30 + next() * 20} 25% ${25 + next() * 45}%)`;
      context.beginPath();
      context.ellipse(next() * width, next() * height, 3 + next() * 9, 2 + next() * 7, next() * 3, 0, Math.PI * 2);
      context.fill();
    }
  }
  if (scene.backdrop === 'busy') {
    for (let prop = 0; prop < 70; prop++) {
      context.fillStyle = `hsl(${next() * 360} ${30 + next() * 50}% ${25 + next() * 50}%)`;
      const x = next() * width;
      const y = next() * height;
      if (next() < .5) context.fillRect(x, y, 30 + next() * 160, 20 + next() * 120);
      else {
        context.beginPath();
        context.arc(x, y, 15 + next() * 70, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  if (scene.props === 'ruler') {
    context.fillStyle = '#f2d23c';
    context.fillRect(60, 540, 840, 64);
    context.fillStyle = '#151515';
    for (let tick = 0; tick <= 84; tick++) context.fillRect(60 + tick * 10, 540, 2, tick % 10 ? 18 : 34);
  }
  if (scene.props === 'shadow') {
    context.save();
    context.shadowColor = 'rgba(40, 35, 30, .55)';
    context.shadowBlur = 24;
    context.shadowOffsetX = 22;
    context.shadowOffsetY = 26;
    paintSpecimen(context, scene.specimen);
    context.restore();
  }
  paintSpecimen(context, scene.specimen);
  if (scene.props === 'glare') {
    context.fillStyle = '#f3f1ec';
    context.beginPath();
    context.ellipse(450, 292, 120, 14, -0.06, 0, Math.PI * 2);
    context.ellipse(560, 300, 40, 10, -0.06, 0, Math.PI * 2);
    context.fill();
  }
  return { photo: context.getImageData(0, 0, width, height), truth, thin, feeler };
}
