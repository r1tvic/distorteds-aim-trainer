'use strict';
// Pure aim maths and scoring, shared by game.js and test.js.

const RAD = Math.PI / 180;
const YAW = 0.07; // degrees Valorant turns per raw mouse count at sensitivity 1
const HFOV = 103; // Valorant's fixed horizontal FOV, defined on a 16:9 picture
const ZOOM_X = 1 / Math.tan((HFOV / 2) * RAD);
const ZOOM_Y = (ZOOM_X * 16) / 9;

const turn = (counts, sens) => counts * sens * YAW * RAD;
const cm360 = (sens, dpi) => (360 / (sens * YAW * dpi)) * 2.54;

const forward = (yaw, pitch) => [
  Math.sin(yaw) * Math.cos(pitch),
  Math.sin(pitch),
  -Math.cos(yaw) * Math.cos(pitch),
];

// Is a point at c (relative to the eye) on screen for this aim?
function onScreen(c, yaw, pitch) {
  const f = forward(yaw, pitch), ahead = c[0] * f[0] + c[1] * f[1] + c[2] * f[2];
  const side = c[0] * Math.cos(yaw) + c[2] * Math.sin(yaw);
  const up = c[1] * Math.cos(pitch) + (c[2] * Math.cos(yaw) - c[0] * Math.sin(yaw)) * f[1];
  return Math.abs(side) * ZOOM_X < ahead && Math.abs(up) * ZOOM_Y < ahead;
}

// Distance along dir to an ellipsoid (rx wide and deep, ry tall) centred at c relative to the eye.
function rayBall(dir, c, rx, ry = rx) {
  const d = [dir[0] / rx, dir[1] / ry, dir[2] / rx];
  const p = [c[0] / rx, c[1] / ry, c[2] / rx];
  const a = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const b = d[0] * p[0] + d[1] * p[1] + d[2] * p[2];
  const disc = b * b - a * (p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - 1);
  if (disc < 0) return Infinity;
  const t = (b - Math.sqrt(disc)) / a;
  return t > 0 ? t : Infinity;
}

// Distance along dir to a box centred at c relative to the eye.
function rayBox(dir, c, half) {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-12) {
      if (Math.abs(c[i]) > half[i]) return Infinity;
      continue;
    }
    const t1 = (c[i] - half[i]) / dir[i], t2 = (c[i] + half[i]) / dir[i];
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far ? near : Infinity;
}

const COLORS = ['#ffffff', '#00ff00', '#7fff00', '#dfff00', '#ffff00', '#00ffff', '#ff00ff', '#ff0000'];

// Reads the primary crosshair out of a Valorant profile code; null if it is not one.
function parseCrosshair(code) {
  const parts = code.trim().replace(/;+$/, '').split(';');
  if (parts[0] !== '0') return null;
  const p = {};
  let section = '';
  for (let i = 1; i < parts.length; ) {
    if (/^[PAS]$/.test(parts[i])) { section = parts[i++]; continue; }
    const key = parts[i], value = parts[i + 1];
    if (!/^[0-9a-z]{1,2}$/i.test(key) || !/^[0-9a-f.]+$/i.test(value ?? '')) return null;
    if (section === 'P') p[key] = value;
    i += 2;
  }
  const num = (key, fallback) => {
    const v = parseFloat(p[key] ?? fallback);
    return Number.isFinite(v) ? Math.min(Math.max(v, 0), 50) : fallback;
  };
  const lines = (n, [show, width, length, offset, alpha]) => ({
    show: num(n + 'b', show) > 0,
    width: num(n + 't', width),
    length: num(n + 'l', length),
    height: num(n + 'g', 0) > 0 ? num(n + 'v', length) : num(n + 'l', length),
    offset: num(n + 'o', offset),
    alpha: num(n + 'a', alpha),
  });
  const custom = p.c === '8' && /^[0-9a-f]{6}/i.test(p.u ?? '') ? '#' + p.u.slice(0, 6) : null;
  return {
    color: custom ?? COLORS[p.c ?? 0] ?? COLORS[0],
    outline: num('h', 1) > 0 ? num('t', 1) : 0,
    outlineAlpha: num('o', 0.5),
    dot: num('d', 0) > 0 ? num('z', 2) : 0,
    dotAlpha: num('a', 1),
    lines: [lines('0', [1, 2, 6, 3, 0.8]), lines('1', [1, 2, 2, 10, 0.35])],
  };
}

// Hip fire values. rate (shots a second), mag, run (share of 6.75 m/s), reload (s), first (degrees) and
// damage ([to metres, head, body]) are the game's own data via valorant-api.com, read 25 December 2026.
// max, walk and moving (degrees added at full walk and run) are from the Valorant wiki's spread tables,
// which match Riot's patch notes 3.0 and 9.10. Angles are the furthest a bullet strays from the crosshair.
const GUNS = {
  Classic: { rate: 6.75, mag: 12, run: 0.85, reload: 1.75, first: 0.4, max: 1.8, walk: 1.1, moving: 2.3, damage: [[30, 78, 26], [50, 66, 22]] },
  Ghost: { rate: 6.75, mag: 13, run: 0.85, reload: 1.5, first: 0.3, max: 1.65, walk: 1.1, moving: 2.3, damage: [[30, 105, 30], [50, 87.5, 25]] },
  Sheriff: { rate: 4, mag: 6, run: 0.8, reload: 2.25, first: 0.25, max: 2.75, walk: 1.2, moving: 3, damage: [[30, 159.5, 55], [50, 145, 50]] },
  Spectre: { rate: 13.333, mag: 30, run: 0.85, reload: 2.25, first: 0.4, max: 1.4, walk: 1, moving: 2.5, damage: [[15, 78, 26], [30, 66, 22], [50, 60, 20]] },
  Bulldog: { rate: 10, mag: 24, run: 0.8, reload: 2.5, first: 0.3, max: 1.25, walk: 3, moving: 6, damage: [[50, 115.5, 35]] },
  Guardian: { rate: 5.25, mag: 12, run: 0.8, reload: 2.5, first: 0.1, max: 1.58, walk: 3, moving: 6, damage: [[50, 195, 65]] },
  Phantom: { rate: 11, mag: 30, run: 0.8, reload: 2.5, first: 0.2, max: 0.9, walk: 3, moving: 6, damage: [[20, 156, 39], [50, 140, 35]] },
  Vandal: { rate: 9.75, mag: 25, run: 0.8, reload: 2.5, first: 0.25, max: 1, walk: 3, moving: 6, damage: [[50, 160, 40]] },
};
const HEALTH = 150; // 100 plus heavy shields
const WALK = 0.61; // walking speed as a share of running, from Riot's stopping test
const DEAD_ZONE = 0.275; // below this share of run speed a shot counts as standing still (patch 3.0)
const SETTLE = 0.36; // seconds until the first-bullet value is back; Riot listed 0.35 to 0.375 for rifles
// shortcut: Riot does not publish how fast spread builds, so it reaches max on the 6th quick shot for every gun.
const heat = (before, gap) => (gap >= SETTLE ? 0 : Math.min(1, before + 0.2));

const damageAt = (gun, metres, part) => (gun.damage.find(([to]) => metres <= to) ?? gun.damage.at(-1))[part === 'head' ? 1 : 2];

// Degrees added for moving, rising from the dead zone to the full walk or run penalty.
function moveError(gun, speed, walking) {
  const slow = walking && speed <= WALK * 1.05, top = slow ? WALK : 1;
  return (slow ? gun.walk : gun.moving) * Math.min(1, Math.max(0, (speed - DEAD_ZONE) / (top - DEAD_ZONE)));
}

// A run counts { t, on } while tracking, or { shots, landed, hits, died, body, ... } while shooting.
// hits are kills; landed also counts shots that hurt without killing, which only guns can do.
const accuracy = (r) => (r.track ? r.on / Math.max(r.t, 1e-9) : r.landed / Math.max(1, r.shots + r.died));
const score = (r) => Math.round(r.track ? 1000 * accuracy(r) : 10 * r.hits * accuracy(r));

function tip(r) {
  const own = r.drill?.tip?.(r);
  if (own) return own;
  const acc = accuracy(r), misses = r.shots - r.landed;
  const harder = r.level < 2 ? ' Try the next level up.' : '';
  if (r.track) {
    if (acc < 0.5) return 'Watch the ball, not your crosshair, and sweep with your arm.';
    if (acc > 0.8) return 'Smooth.' + harder;
    return 'Most time is lost when it changes direction. Ease off your grip there.';
  }
  if (r.shots + r.died < 5) return '';
  if (r.ran > 0.2 * r.shots) return `${r.ran} of ${r.shots} shots left while you were moving. Let go of the key, then click.`;
  if (r.spread > 2 && r.spread >= misses / 2) return 'You were on target but the bullets strayed. Leave a short gap between taps.';
  if (r.died > 0.3 * (r.hits + r.died)) return r.drill?.advice ?? 'Rest your crosshair at head height, just off a cover edge, before anyone peeks.';
  if (r.body > 2 && r.body >= (r.gun ? r.landed : misses) / 2) return 'Too many shots hit the body. Keep your crosshair at head height.';
  if (acc < 0.8) {
    if (r.long > 2 && r.long > 2 * r.short) return 'You are flicking past the target. Stop slightly early, then correct.';
    if (r.short > 2 && r.short > 2 * r.long) return 'Your flicks stop short. Commit to the full distance, then click.';
    return 'Slow down. Get above 80% accuracy first, then add speed.';
  }
  if (acc > 0.93) return 'Very clean. Push the pace.' + harder;
  return 'Good balance. Shave time off each hit without dropping accuracy.';
}

// ---------------------------------------------------------------- analysis

// Where the first big movement of a flick stopped, as a share of the distance needed: 1 is dead on,
// more is past the target. path is [ms, yaw, pitch] samples since the last hit; from and to are [yaw, pitch].
function flickGain(path, from, to) {
  const x = to[0] - from[0], y = to[1] - from[1], need = x * x + y * y;
  const at = path.map(([ms, yaw, pitch]) => [ms, ((yaw - from[0]) * x + (pitch - from[1]) * y) / need]);
  let top = 0, j = 0;
  for (let i = 1; i < at.length; i++) {
    while (at[i][0] - at[j][0] > 20) j++; // speed over the last 20 ms; a longer silence means the mouse stopped
    const speed = j < i ? (at[i][1] - at[j][1]) / (at[i][0] - at[j][0]) : 0;
    top = Math.max(top, speed);
    if (at[i - 1][1] > 0.4 && speed < top * 0.15) return at[i - 1][1];
  }
  return at.length ? at.at(-1)[1] : null;
}

const WIDE = 8; // degrees; shorter flicks say more about steadiness than about sensitivity
const FLICKS_NEEDED = 200; // about two warm-ups

// Should this sensitivity change? Uses only standing-still flicks made at exactly this sensitivity and DPI.
function judgeSens(log, sens, dpi) {
  const gains = log.filter((r) => !r.moving && r.sens === sens && r.dpi === dpi)
    .flatMap((r) => r.flicks).filter(([need]) => need >= WIDE).map(([, gain]) => gain).slice(-600).sort((a, b) => a - b);
  if (gains.length < FLICKS_NEEDED) return { count: gains.length };
  const mid = gains[gains.length >> 1];
  const far = gains.filter((g) => g > 1.05).length, near = gains.filter((g) => g < 0.85).length;
  let next = sens;
  if (mid > 1.04 && far > 2 * near) next = sens * Math.max(0.9, 1 / mid);
  if (mid < 0.85 && near > 2 * far) next = sens * Math.min(1.1, 0.95 / mid);
  return { count: gains.length, mid, next: Math.round(next * 1000) / 1000 };
}

// What to work on, worst first, from the last 30 runs.
function findings(log) {
  const runs = log.slice(-30), found = [];
  const total = (list, key) => list.reduce((sum, r) => sum + r[key], 0);
  const percent = (share) => Math.round(share * 100) + '%';
  // Adds a finding when share is over limit, ranked by how far over it is.
  const check = (share, limit, drill, title, why, fix) => {
    if (share > limit) found.push({ weight: (share - limit) / (1 - limit), drill, title, why, fix });
  };

  // At Hallway distances even a careful first bullet strays, so it says nothing about tapping too fast.
  const armed = runs.filter((r) => r.gun && r.shots && r.drill !== 'hallway'), armedShots = total(armed, 'shots');
  if (armedShots >= 40) {
    const ran = total(armed, 'ran') / armedShots, strayed = total(armed, 'spread') / armedShots;
    check(ran, 0.12, 'flick', 'Stop before you shoot', `${percent(ran)} of your gun shots left while you were still moving.`, 'Let go of the key, or tap the opposite one, then click. Accuracy is back in about a tenth of a second.');
    if (ran <= 0.12) check(strayed, 0.1, 'flick', 'Slow your taps', `${percent(strayed)} of your shots were aimed right but strayed from spread.`, 'Leave about a third of a second between taps at range, so each one is a first bullet.');
  }
  const precise = runs.filter((r) => ['grid', 'flick', 'micro'].includes(r.drill)), shots = total(precise, 'shots');
  if (shots >= 60) {
    const missed = 1 - total(precise, 'landed') / shots;
    const worst = precise.reduce((a, b) => (b.landed / (b.shots || 1) < a.landed / (a.shots || 1) ? b : a)).drill;
    check(missed, 0.2, worst, 'Slow down and hit first', `${percent(missed)} of your shots at still targets miss.`, 'Take the time to see your crosshair on the target before you click. Speed follows.');
    if (missed < 0.06) check(1 - missed, 0.9, worst, 'Go faster', `You land ${percent(1 - missed)} of your shots at still targets.`, 'You have accuracy to spare. Push until you land about 85 to 90%, or move up a level.');
  }
  const bots = runs.filter((r) => ['flick', 'strafe', 'peek'].includes(r.drill)), botShots = total(bots, 'shots');
  if (botShots >= 40) {
    const body = total(bots, 'body') / botShots;
    check(body, 0.15, 'flick', 'Raise your crosshair', `${percent(body)} of your shots at bots hit the body.`, 'Keep the crosshair at head height all the time, so you only have to move sideways.');
  }
  const peeks = runs.filter((r) => r.drill === 'peek'), met = total(peeks, 'died') + total(peeks, 'hits');
  if (met >= 15) {
    const died = total(peeks, 'died') / met;
    check(died, 0.3, 'peek', 'Get ready for the peek', `Enemies shot you first in ${percent(died)} of peeks.`, 'Rest your crosshair just off a cover edge at head height, and wait there instead of in the middle.');
  }
  const tracks = runs.filter((r) => r.drill === 'track'), secs = total(tracks, 'secs');
  if (secs >= 50) {
    const off = 1 - total(tracks, 'on') / secs;
    check(off, 0.4, 'track', 'Follow more smoothly', `You are off the ball ${percent(off)} of the time.`, 'Watch the ball, not the crosshair, and loosen your grip when it changes direction.');
  }
  return found.sort((a, b) => b.weight - a.weight).slice(0, 3);
}

if (typeof module !== 'undefined') {
  module.exports = { RAD, ZOOM_X, ZOOM_Y, turn, cm360, forward, onScreen, rayBall, rayBox, parseCrosshair, accuracy, score, tip, GUNS, heat, damageAt, moveError, flickGain, judgeSens, findings };
}
