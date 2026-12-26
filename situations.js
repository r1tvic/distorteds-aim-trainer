'use strict';
// The Situations: short scenes from real rounds. They use the helpers in game.js, which loads after this file.
// Where no source is named, distances and timings are estimates chosen to play well.

const CROUCH = 0.68; // crouched height as a share of standing; Riot does not publish it
const DEFUSE = 3.5; // seconds left once the spike is half defused, as in Valorant
const pose = (t, k) => { t.k = k; t.y = (t.base ?? 0) + EYE[1] * k; };
const toward = (now, want, most) => now + Math.sign(want - now) * Math.min(Math.abs(want - now), most);

// Shoots you after having you in sight for `limit` seconds, wherever it stands.
function stare(t, dt, i, limit) {
  if (!clear(t)) return;
  if (!t.seen) S.since = S.t;
  if ((t.seen += dt) > limit) lose(t, i);
}

// ---------------------------------------------------------------- flashes
// blind is the longest blind time: Riot's patch notes 11.08, and 5.01 for Phoenix. warn is the time from cast to pop:
// Breach and Phoenix 0.5 s, KAY/O 1.6 s overhand and 1 s underhand. Vyse and Yoru (0.6 s after the bounce) are estimates.
// throw(s) gives the flash's path for side s of the door: at(seconds) is its position.

const DOOR = { z: -12, half: 1.6, top: 3.6 };
const spot = ([x, y, z]) => ({ x, y, z });
const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const onWall = (s, x, y) => () => spot([s * x, y, DOOR.z + 0.35]);

const FLASHES = {
  Breach: { blind: 2.25, color: [1, 0.55, 0.1], throw: (s) => ({ warn: 0.5, at: onWall(s, pick(2.4, 6), pick(1.3, 2.6)) }) },
  Vyse: { blind: 2, color: [0.72, 0.45, 1], throw: (s) => ({ warn: 0.5, at: onWall(s, pick(2.4, 7), pick(0.4, 3.2)) }) },
  Phoenix: {
    blind: 1.5, color: [1, 0.35, 0.05],
    throw: (s) => {
      const from = [s * 2.6, 1.6, DOOR.z - 1], bend = [-s * 0.6, 1.9, DOOR.z + 0.5], to = [s * 2.6, 2.1, DOOR.z + 3.5];
      return { warn: 0.5, at: (t) => spot(mix(mix(from, bend, t / 0.5), mix(bend, to, t / 0.5), t / 0.5)) };
    },
  },
  Yoru: {
    blind: 1.5, color: [0.2, 0.45, 1],
    throw: (s) => {
      const from = [s * 0.9, 1.6, DOOR.z - 1], floor = [-s * 1.6, 0.1, DOOR.z + 4], to = [-s * 3.4, 2, DOOR.z + 6.5];
      return { warn: 0.95, at: (t) => spot(t < 0.35 ? mix(from, floor, t / 0.35) : mix(floor, to, (t - 0.35) / 0.6)) };
    },
  },
  'KAY/O': {
    blind: 2.25, color: [0.85, 0.95, 1],
    throw: (s) => {
      const over = Math.random() < 0.5, warn = over ? 1.6 : 1; // over the wall, or underhand through the door
      const from = over ? [s * 3, 1.6, DOOR.z - 2] : [s * 0.8, 1.2, DOOR.z - 1], to = [-s * 1.8, 0.2, DOOR.z + (over ? 6 : 4.5)], rise = over ? 3.4 : 0.6;
      return { warn, at: (t) => {
        const u = Math.min(1, t / (warn * 0.75)), p = mix(from, to, u); // lies on the floor for the last quarter
        return spot([p[0], p[1] + 4 * rise * u * (1 - u), p[2]]);
      } };
    },
  },
};

function pop(f) {
  const { x, y, z } = f.at, hit = onScreen(rel(f.at), yaw, pitch) && clear(f.at);
  f.popped = true;
  play('pop', f.at);
  note('flash', f.name, +x.toFixed(2), +y.toFixed(2), +z.toFixed(2), +hit);
  if (hit) {
    S.caught[f.name] = (S.caught[f.name] ?? 0) + 1;
    S.blind = FLASHES[f.name].blind + 1; // full white for the blind time, then a second of fading out
    say(`Flashed by ${f.name}`, 1.5);
  } else {
    S.dodged++;
    S.blind = Math.max(S.blind, 0.3); // off screen, Valorant still flashes you a little; how much is an estimate
  }
}
const caughtBy = (s) => Object.entries(s.caught).sort((a, b) => b[1] - a[1]);
const caughtTotal = (s) => caughtBy(s).reduce((sum, [, n]) => sum + n, 0);

// ---------------------------------------------------------------- site
// Each spot has a hidden and a shown x on its lane; base is the ground it stands on, glitch means it stands up from behind a box.

const SITE = [
  { x: -6.5, y: 1.3, z: -12, half: [1.1, 1.3, 1.1] }, // tall box
  { x: -2.2, y: 0.65, z: -10, half: [0.9, 0.65, 0.6] }, // low box
  { x: 5.5, y: 1, z: -14, half: [2.2, 1, 2] }, // platform
  { x: 6.7, y: 2, z: -13, half: [0.9, 2, 0.6] }, // stack on the platform
  { x: -5, y: 3.3, z: -18.5, half: [4, 0.1, 1.5] }, // ledge
  { x: -5, y: 5, z: -17.6, half: [0.7, 1.6, 0.3] }, // pillar on the ledge
  { x: 0.8, y: 1.5, z: -18, half: [1.2, 1.5, 0.5] }, // back box
  { x: 8.5, y: 1.1, z: -8, half: [1, 1.1, 1] }, // close box
];
const SPOTS = [
  { z: -13.8, hide: -7.4, show: -5.1 }, { z: -13.8, hide: -8.4, show: -10.3 },
  { z: -11.2, hide: -2.5, show: -2.5, glitch: true },
  { z: -14.6, hide: 7.5, show: 5.9, base: 2 },
  { z: -18.6, hide: -5.3, show: -3.9, base: 3.4 }, { z: -18.6, hide: -5.3, show: -6.65, base: 3.4 },
  { z: -19.2, hide: 0.85, show: 2.8 }, { z: -19.2, hide: 0.85, show: -1.05 },
  { z: -9.6, hide: 9.3, show: 7.4 },
];

const SMOKE = { x: 0, y: 1.2, z: -14.5, r: 4.1 }; // 4.1 m is the radius of Omen's smoke

// ---------------------------------------------------------------- drills

const SITUATIONS = [
  {
    id: 'bait', name: 'Bait', about: 'They fake a peek first. Wait for the head.',
    covers: () => threeCovers(),
    spawn: () => ({ ...hider(), fakes: Math.floor(pick(0, 3)), out: 0 }),
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return tuck(t);
      if (!t.fakes) return swing(t, dt, i, [1.3, 0.9, 0.65][S.level]);
      t.bait = true;
      t.x = edge(t) - t.side * (0.5 - 0.36 * Math.sin((Math.PI * t.out) / 0.45)); // the head stays just behind the edge
      if ((t.out += dt) < 0.45) return;
      Object.assign(t, { bait: false, out: 0, fakes: t.fakes - 1, wait: pick(0.2, 0.9) });
    },
    // Shooting at a shoulder never counts, and the enemy swings at once.
    foul() {
      const t = S.targets[0];
      if (!t.bait) return;
      S.baited++;
      Object.assign(t, { bait: false, fakes: 0 });
      return 'That was bait';
    },
    rows: (s) => [['Shots at the bait', s.baited]],
    tip: (s) => s.baited > 2 && `You shot at the bait ${s.baited} times. Wait until you see a head.`,
  },
  {
    id: 'crouch', name: 'Crouch', about: 'They crouch mid-fight. Follow the head.',
    covers: () => threeCovers(),
    spawn: () => ({ ...hider(), low: Math.random() < 0.4, change: pick(0.1, 0.45) }),
    move(t, dt, i) {
      if (!t.seen) pose(t, t.low ? CROUCH : 1);
      else {
        if ((t.change -= dt) < 0) Object.assign(t, { low: !t.low, change: pick(0.35, 0.8) });
        pose(t, toward(t.k, t.low ? CROUCH : 1, ((1 - CROUCH) * dt) / 0.2));
      }
      if ((t.wait -= dt) > 0) return tuck(t);
      swing(t, dt, i, [1.7, 1.3, 1][S.level]);
    },
  },
  {
    id: 'clutch', name: 'Clutch', about: 'Beat three in a row without dying.',
    covers: () => threeCovers(),
    spawn(prev) {
      const over = !prev || prev.lost || !S.round.length;
      if (over) {
        if (prev) say(prev.lost ? 'Round lost' : 'Round won', 1.2);
        if (prev && !prev.lost) S.won++;
        S.round = [...S.covers].sort(() => Math.random() - 0.5);
      }
      return { ...hider(S.round.pop()), wait: over ? 1.8 : [0.9, 0.6, 0.4][S.level] * pick(0.6, 1.4) };
    },
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return tuck(t);
      swing(t, dt, i, [1.3, 0.9, 0.65][S.level]);
    },
    rows: (s) => [['Rounds won', `${s.won} of ${s.won + s.died}`]],
  },
  {
    id: 'flash', name: 'Flash', about: 'Dodge the flash, turn back and shoot.',
    covers: () => [-1, 1].map((s) => ({ x: s * (DOOR.half + 8), y: DOOR.top / 2, z: DOOR.z, half: [8, DOOR.top / 2, 0.2] })),
    spawn(prev) {
      const t = { ...hider(), wait: pick(0.7, 1.8), after: pick(0.1, 0.5) }, names = Object.keys(FLASHES).filter((n) => n !== prev?.flash?.name);
      t.side = -Math.sign(t.cover.x); // comes out into the door
      if (Math.random() < 0.8) { // now and then they swing without a flash
        const name = names[Math.floor(Math.random() * names.length)];
        t.flash = { name, age: 0, fly: FLASHES[name].throw(coin()) };
      }
      return t;
    },
    move(t, dt, i) {
      const f = t.flash;
      if ((t.wait -= dt) > 0) return tuck(t);
      if (f && !f.popped) {
        const { warn, at } = f.fly;
        if (!f.at) play(f.name, at(0));
        f.at = at(Math.min((f.age += dt), warn));
        if (f.age >= warn) pop(f);
        return tuck(t);
      }
      if ((t.after -= dt) > 0) return tuck(t);
      swing(t, dt, i, [1.6, 1.25, 1][S.level]);
    },
    show() {
      const f = S.targets[0]?.flash;
      if (!f?.at || f.popped) return;
      const { x, y, z } = f.at, size = 0.08 + 0.12 * (f.age / f.fly.warn);
      put('ball', x, y, z, size, size, size, FLASHES[f.name].color, FLAT);
    },
    rows(s) {
      const hit = caughtTotal(s);
      return [['Flashes dodged', `${s.dodged} of ${s.dodged + hit}`, caughtBy(s).map((c) => c.join(' ')).join(', ')]];
    },
    tip(s) {
      const hit = caughtTotal(s);
      return hit > 2 && hit > s.dodged / 3 && `${caughtBy(s)[0][0]} caught you most. Turn until the flash is off your screen, then come straight back.`;
    },
  },
  {
    id: 'behind', name: 'Behind', about: 'Hear footsteps, turn and shoot.',
    room: { front: 16 },
    spawn() {
      const t = place(yaw / RAD + coin() * pick(75, 180), pick(8, 11));
      return { ...t, x: t.x + EYE[0], z: t.z + EYE[2], wait: pick(0.5, 1.4), seen: 0, steps: 0 };
    },
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return;
      if (!t.seen) S.since = S.t;
      t.seen += dt;
      const [x, , z] = rel(t), far = Math.hypot(x, z);
      if (t.seen > t.steps * 0.32) {
        t.steps++;
        play('step', { ...t, y: 0.2 });
        if (!settings.sound) {
          const off = Math.atan2(Math.sin(Math.atan2(x, -z) - yaw), Math.cos(Math.atan2(x, -z) - yaw)) / RAD;
          say(Math.abs(off) > 150 ? 'Behind you' : off > 0 ? 'Right' : 'Left', 0.4);
        }
      }
      if (far > 6) {
        t.x -= (x / far) * 2.5 * dt;
        t.z -= (z / far) * 2.5 * dt;
      }
      if (t.seen > [2.4, 1.9, 1.5][S.level]) lose(t, i);
    },
    advice: 'Turn in one big swing with your arm, then correct with your wrist. If your mat is too short, lift and re-centre between fights.',
  },
  {
    id: 'defuse', name: 'Defuse', about: 'Only a sliver shows. Stop the defuse in time.', lost: 'Defused',
    covers: () => [[-5, -11], [1, -15], [6, -12.5]].map(([x, z]) => ({ x, y: 1.15, z, half: [0.8, 1.15, 0.4] })),
    spawn(prev) {
      const t = hider(until(() => S.covers[Math.floor(Math.random() * 3)], (c) => c !== prev?.cover));
      t.z = t.cover.z - 1;
      t.to = edge(t) + t.side * [0.06, 0, -0.05][S.level]; // where its head stops, from the edge of the cover
      return { ...t, wait: pick(0.4, 1.1), left: [DEFUSE, 2.6, 1.9][S.level], ticks: 0 };
    },
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return tuck(t);
      if (t.x !== t.to) return void (t.x = toward(t.x, t.to, RUN * dt));
      if (!t.seen) S.since = S.t;
      t.seen += dt;
      const left = t.left - t.seen;
      if (t.seen > t.ticks * 0.25) {
        t.ticks++;
        play('tick', t);
      }
      if (!(S.told > S.t + 0.05)) say(`Defusing ${Math.max(0, left).toFixed(1)}`, 0.05); // lets other messages finish
      if (left < 0) lose(t, i);
    },
    show() {
      const t = S.targets[0];
      if (t) put('box', edge(t) + t.side * 0.45, 0.25, t.z, 0.22, 0.5, 0.22, [0.2, 0.85, 0.8]); // the spike
    },
    advice: 'You ran out of time. Settle on the sliver once, then shoot. Do not wait for more of the head.',
  },
  {
    id: 'site', name: 'Site', about: 'Nine spots: boxes, corners and a ledge.',
    covers: () => SITE,
    spawn(prev) {
      const { hide, show, z, base = 0, glitch } = until(() => SPOTS[Math.floor(Math.random() * SPOTS.length)], (s) => s.show !== prev?.to);
      const t = { x: hide, to: show, z, base, glitch, r: HEAD, bot: true, wait: pick(0.4, 1.4), seen: 0 };
      pose(t, glitch ? CROUCH : 1);
      return t;
    },
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return;
      t.x = toward(t.x, t.to, RUN * dt);
      if (t.glitch) pose(t, toward(t.k, 1, ((1 - CROUCH) * dt) / 0.2));
      stare(t, dt, i, [2, 1.5, 1.1][S.level]);
    },
    advice: 'Keep your crosshair at the height of a head on the next spot, not on the boxes. The ledge is the one people forget.',
  },
  {
    id: 'smoke', name: 'Smoke', about: 'They walk out of smoke. Hold the edges.', smokes: [SMOKE],
    covers: () => [-1, 1].map((s) => ({ x: s * 9.6, y: 1.8, z: SMOKE.z - 0.5, half: [8, 1.8, 0.2] })),
    spawn: () => ({ x: coin() * 3, y: EYE[1], z: SMOKE.z - 2.5, r: HEAD, bot: true, wait: pick(0.3, 1.4), seen: 0, way: coin() * pick(35, 80) * RAD, gone: 0 }),
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return;
      t.gone = toward(t.gone, SMOKE.r + 1.1, RUN * dt);
      t.x = SMOKE.x + Math.sin(t.way) * t.gone;
      t.z = SMOKE.z + Math.cos(t.way) * t.gone;
      stare(t, dt, i, [1.3, 0.95, 0.7][S.level]);
    },
    show: () => put('ball', SMOKE.x, SMOKE.y, SMOKE.z, SMOKE.r, SMOKE.r, SMOKE.r, [0.5, 0.47, 0.6]),
    advice: 'Rest your crosshair at head height just outside one edge of the smoke, and be ready to flick to the other.',
  },
  {
    id: 'hallway', name: 'Hallway', about: 'Tiny heads cross a far gap. Be quick.', lost: 'Got across',
    room: { back: -48 },
    covers: () => {
      const z = -[24, 32, 42][S.level], gap = [4, 3, 2.2][S.level] / 2, side = (gap + 3.5) / 2;
      return [-1, 1].flatMap((s) => [
        { x: s * 4, y: 2.2, z: (z - 6) / 2, half: [0.5, 2.2, (-z - 6) / 2] },
        { x: s * side, y: 1.6, z, half: [side - gap, 1.6, 0.2] },
      ]);
    },
    spawn() {
      const cover = S.covers[1], side = coin(), x = Math.abs(cover.x);
      return { x: -side * x * 1.05, to: side * x * 1.05, y: EYE[1], z: cover.z - 0.8, r: HEAD, bot: true, wait: pick(0.6, 2), seen: 0 };
    },
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return;
      t.x = toward(t.x, t.to, RUN * dt);
      stare(t, dt, i, Infinity);
      if (t.x === t.to) lose(t, i);
    },
    advice: 'Do not chase them. Hold your crosshair still in the gap at head height and click as the head arrives.',
    tip: (s) => s.spread > 2 && s.spread >= (s.shots - s.landed) / 2 && `At this range the first bullet of a ${s.gun} often strays past a head. The Guardian is the most precise here.`,
  },
];
