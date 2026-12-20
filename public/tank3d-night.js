// The time of day in the three-dimensional tank: what it is by the clock, and what that is to a specimen
// that is active in one of them. Plain numbers, so that the rules can be tried without a tank.

const smooth = (from, to, value) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// How much of a night it is where the watcher is, from 0 in the day to 1. It gets light from half past five
// to seven and dark from six to half past seven in the evening, all year round.
const nightBy = hour => 1 - smooth(5.5, 7, hour) * (1 - smooth(18, 19.5, hour));

// The light at an hour of the day: how much of a night it is, and how much of the glow of a low sun there is,
// in the morning from five to half past eight and in the evening from half past four to eight.
export const lightBy = hour => ({
  night: nightBy(hour),
  dawn: smooth(5, 6.5, hour) * (1 - smooth(6.5, 8.5, hour)),
  dusk: smooth(16.5, 18.5, hour) * (1 - smooth(18.5, 20, hour)),
});

export const hourAt = date => date.getHours() + date.getMinutes() / 60;
export const lightAt = date => lightBy(hourAt(date));

// Four times of day, each at the hour when it is most itself, and the light of each.
export const hours = { day: 12, dusk: 18.5, night: 0, dawn: 6.5 };
export const moments = Object.fromEntries(Object.entries(hours).map(([name, hour]) => [name, lightBy(hour)]));

// Which of the four an hour belongs to.
export function momentOf(hour) {
  const { night, dawn, dusk } = lightBy(hour);
  if (night > .5) return 'night';
  return dawn > .2 ? 'dawn' : dusk > .2 ? 'dusk' : 'day';
}

// How awake a specimen is, from -1 at rest to 1. Its owner has set when it is active: 'night' or 'day'.
// One that nothing was set for is at 0 throughout, and lives as it would with no night at all.
export function wakefulness(activity, night) {
  return activity === 'night' ? night * 2 - 1 : activity === 'day' ? 1 - night * 2 : 0;
}

// What that comes to: how many times as long it rests, how many times as fast it goes, how many of the places
// it thinks of are by the stone or the weed it likes, how much it likes them, and how gladly it goes far.
export function habits(wake) {
  const up = Math.max(0, wake);
  const down = Math.max(0, -wake);
  return {
    rest: (1 - up * .45) * (1 + down * 2.5),
    pace: 1 + up * .15 - down * .35,
    haunts: .5 - up * .25 + down * .35,
    liking: 1 - up * .5 + down * .8,
    roaming: 1 + up * .4 - down * .9,
  };
}
