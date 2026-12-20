// Day and night in the three-dimensional tank: which it is by the clock, and what that is to a specimen
// that is active in one of them. Plain numbers, so that the rules can be tried without a tank.

const smooth = (from, to, value) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// How much of a night it is where the watcher is, from 0 in the day to 1. It gets light from half past five
// to seven and dark from six to half past seven in the evening, all year round.
export function nightAt(date) {
  const hour = date.getHours() + date.getMinutes() / 60;
  return 1 - smooth(5.5, 7, hour) * (1 - smooth(18, 19.5, hour));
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
