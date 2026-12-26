'use strict';

const $ = (id) => document.getElementById(id);
const pick = (a, b) => a + Math.random() * (b - a);
const until = (make, ok) => {
  let made;
  for (let i = 0; i < 40; i++) if (ok((made = make()))) break;
  return made;
};
const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const HEAD = 0.13; // metres; heads sit at eye height, as they do on flat ground in Valorant
const RUN = 5.4; // metres per second, Valorant's rifle run speed
const SECONDS = 60;
const LEVELS = ['Easy', 'Medium', 'Hard'];
const CROSSHAIR = '0;P;c;5;h;0;0l;4;0o;2;0a;1;0f;0;1b;0';

const settings = { sens: 0.28, dpi: 800, code: '', level: 1, timed: true, sound: true, moving: false, gun: '', endless: true, tab: 0, ...load('settings', {}) };
const runs = load('runs', {}); // { "flick1": [score, score, ...] } per setup (see keyOf), oldest first
const log = load('log', []); // details of the last 500 runs, for the analysis

// Moving and guns change how hard a drill is, so each setup keeps its own scores.
const keyOf = (drill, { level, moving, gun, endless }) => drill.id + level + (moving ? 'm' : '') + (gun && !drill.track ? ':' + gun + (endless ? '+' : '') : '');

// ---------------------------------------------------------------- drills
// spawn() makes one target; move() runs it each frame. S is the current run, S.level is 0 to 2.

const place = (yaw, dist, more) => ({
  yaw, x: dist * Math.sin(yaw * RAD), y: EYE[1], z: -dist * Math.cos(yaw * RAD), r: HEAD, bot: true, ...more,
});

const coin = () => (Math.random() < 0.5 ? -1 : 1);
const threeCovers = () => {
  const z = -[9, 13, 18][S.level];
  return [-1, 0, 1].map((side) => ({ x: side * z * 0.42, y: 1.15, z, half: [0.8, 1.15, 0.2] }));
};
// An enemy waiting behind a cover, about to come out on one side of it.
const hider = (cover = S.covers[Math.floor(Math.random() * S.covers.length)], side = coin()) => ({
  x: cover.x, y: EYE[1], z: cover.z - 0.7, r: HEAD, bot: true, side, cover, wait: pick(0.4, 1.6), seen: 0,
});
// Where your sight line past that side of the cover meets the enemy's lane, wherever you are standing.
const edge = (t) => {
  const { x, z, half } = t.cover, corner = x + t.side * half[0] - EYE[0];
  return EYE[0] + (EYE[2] - t.z) * t.side * Math.max(...[-1, 1].map((k) => (t.side * corner) / (EYE[2] - z - k * half[2])));
};
const tuck = (t) => void (t.x = edge(t) - t.side * 0.8);
// Swings out of cover and shoots you after having you in sight for `limit` seconds.
function swing(t, dt, i, limit) {
  const out = edge(t), go = out + t.side * 0.6 - t.x;
  t.x += Math.sign(go) * Math.min(Math.abs(go), RUN * dt);
  if ((t.x - out) * t.side < -t.r) return;
  if (!t.seen) S.since = S.t;
  if ((t.seen += dt) > limit) lose(t, i);
}
// The enemy won this one: shot you first, or got away in the drills that name it in `lost`.
function lose(t, i) {
  t.lost = true;
  S.died++;
  if (S.drill.lost) say(S.drill.lost);
  else S.hurt = 0.25;
  play('died');
  note('died', t.id);
  newTarget(t, i);
}

const DRILLS = [
  {
    id: 'grid', name: 'Grid', about: 'Three balls up. Hit them in any order.', count: 3, still: true,
    spawn: (prev) => until(
      () => ({ x: pick(-3.6, 3.6), y: pick(0.7, 3.8), z: -9, r: [0.42, 0.3, 0.2][S.level] }),
      (t) => [prev, ...S.targets].every((o) => !o || Math.hypot(t.x - o.x, t.y - o.y) > t.r * 3),
    ),
  },
  {
    id: 'flick', name: 'Flick', about: 'One head at a time, anywhere in front of you.', still: true,
    spawn: (prev) => until(
      () => place(pick(-1, 1) * [25, 33, 40][S.level], pick(...[[7, 11], [10, 17], [15, 21]][S.level])),
      (t) => Math.abs(t.yaw - (prev?.yaw ?? 0)) > 10,
    ),
  },
  {
    id: 'micro', name: 'Micro', about: 'Tiny corrections from one target to the next.', still: true,
    spawn: (prev) => until(() => {
      const a = pick(0, 2 * Math.PI), by = pick(1.5, 4.5);
      const yaw = (prev?.yaw ?? 0) + by * Math.cos(a), pitch = (prev?.pitch ?? 0) + by * Math.sin(a);
      const [x, y, z] = forward(yaw * RAD, pitch * RAD).map((v) => v * 12);
      return { yaw, pitch, x, y: EYE[1] + y, z, r: [0.2, 0.14, 0.1][S.level] };
    }, (t) => Math.abs(t.yaw) < 14 && Math.abs(t.pitch) < 6),
  },
  {
    id: 'strafe', name: 'Strafe', about: 'A bot dodging side to side. Tap the head.',
    spawn: (prev) => until(
      () => place(pick(-18, 18), pick(...[[7, 10], [9, 15], [13, 20]][S.level])),
      (t) => Math.abs(t.yaw - (prev?.yaw ?? 0)) > 4,
    ),
    move(t, dt) {
      t.home ??= t.x;
      t.v ??= (Math.random() < 0.5 ? -1 : 1) * RUN * [0.45, 0.75, 1][S.level];
      t.turnIn = (t.turnIn ?? pick(0.35, 0.9)) - dt;
      if (t.turnIn < 0 || (t.x - t.home) * Math.sign(t.v) > 2.5) {
        t.v = -t.v;
        t.turnIn = pick(0.35, 0.9);
      }
      t.x += t.v * dt;
    },
  },
  {
    id: 'track', name: 'Track', about: 'Stay on a moving ball. No clicking.', track: true,
    spawn: () => ({ x: 0, y: EYE[1], z: -9, r: [0.36, 0.27, 0.2][S.level], v: 0, want: 0, turnIn: 0 }),
    move(t, dt) {
      const top = RUN * [0.4, 0.65, 0.95][S.level];
      if ((t.turnIn -= dt) < 0) {
        t.want = (Math.random() < 0.5 ? -1 : 1) * pick(0.5, 1) * top;
        t.turnIn = pick(0.5, 1.6);
      }
      if (Math.abs(t.x) > 5) t.want = -Math.sign(t.x) * top;
      t.v += (t.want - t.v) * Math.min(1, dt * 9);
      t.x += t.v * dt;
      t.y = EYE[1] + 0.6 * Math.sin(S.t * 0.9);
      t.on = rayBall(forward(yaw, pitch), rel(t), t.r) < Infinity;
      if (t.on) S.on += dt;
    },
  },
  {
    id: 'peek', name: 'Peek', about: 'Enemies swing from cover. Shoot first.',
    covers: threeCovers,
    spawn: () => hider(),
    move(t, dt, i) {
      if ((t.wait -= dt) > 0) return tuck(t);
      swing(t, dt, i, [1.3, 0.9, 0.65][S.level]);
    },
  },
];
const BASICS = DRILLS.length; // the warm-up plays these
DRILLS.push(...SITUATIONS);

// ---------------------------------------------------------------- state

let mode = 'menu'; // menu, starting (waiting for the mouse), play, pause, result
let S = null; // the current run
let warmup = null; // finished results while the warm-up plays, else null
let yaw = 0, pitch = 0;
let raw = true; // false if Edge could not give unaccelerated mouse counts
let effects = [], marks = [];

const rel = (o) => [o.x - EYE[0], o.y - EYE[1], o.z - EYE[2]];
const setRoom = (room) => Object.assign(ROOM, { back: -32, front: 4 }, room);
// Shows a short message during a run.
const say = (text, secs = 0.7) => {
  if ($('say').textContent !== text) $('say').textContent = text;
  S.told = S.t + secs;
};
// Can you see this point, with no cover or smoke in the way?
function clear(o) {
  const to = rel(o), far = Math.hypot(...to), dir = to.map((v) => v / far);
  return S.covers.every((c) => rayBox(dir, rel(c), c.half) > far) && S.smokes.every((s) => rayBall(dir, rel(s), s.r) > far);
}

function start(drill, inWarmup = false) {
  if (!inWarmup) warmup = null;
  S = {
    drill, track: drill.track, level: settings.level, limit: settings.timed || inWarmup ? SECONDS : Infinity,
    t: inWarmup ? -4 : -2, since: 0, from: [0, 0], targets: [], covers: [], smokes: [], hurt: 0, blind: 0,
    shots: 0, landed: 0, heads: 0, hits: 0, died: 0, body: 0, long: 0, short: 0, spread: 0, ran: 0, ms: 0, on: 0,
    moving: settings.moving, vx: 0, vz: 0, path: [], flicks: [],
    gun: drill.track ? '' : settings.gun, endless: settings.endless, heat: 0, fired: -9, ready: 0, reloaded: 0,
    baited: 0, won: 0, dodged: 0, caught: {},
  };
  S.ammo = GUNS[S.gun]?.mag;
  tape = { began: performance.now(), ids: 0, lastMouse: 0, lastFrame: 0, frames: 0, events: [], mouse: [], player: [], paths: {} };
  EYE[0] = EYE[2] = 0;
  S.covers = drill.covers?.() ?? [];
  S.smokes = drill.smokes ?? [];
  setRoom(drill.room);
  yaw = pitch = 0;
  effects = [];
  marks = [];
  if (settings.sound && !audio) {
    audio = new AudioContext({ latencyHint: 'interactive' });
    new PannerNode(audio, { panningModel: 'HRTF' }); // loads the 3D sound data before the first sound needs it
  }
  resume();
}

function startWarmup() {
  warmup = [];
  start(DRILLS[0], true);
}

const restart = () => (warmup ? startWarmup() : start(S.drill));

function resume() {
  if (document.pointerLockElement) return show('play');
  show('starting');
  lock();
}

// Edge refuses to hide the cursor again for about a second after Esc, so keep asking for a while.
async function lock(tries = 10) {
  try {
    await view.requestPointerLock({ unadjustedMovement: true });
    raw = true;
  } catch (error) {
    if (mode !== 'starting') return;
    if (error.name === 'NotSupportedError') {
      raw = false;
      view.requestPointerLock()?.catch(() => show('pause'));
    } else if (tries) setTimeout(lock, 200, tries - 1);
    else show('pause');
  }
}

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) {
    if (mode !== 'starting') return document.exitPointerLock();
    show('play');
    // A window shrinks the picture, so the same hand movement covers less of the screen than in Valorant.
    // This has to come after the mouse lock: going full screen uses up the click that allows both.
    if (!matchMedia('(display-mode: fullscreen)').matches) document.documentElement.requestFullscreen().catch(() => {});
  } else if (mode === 'play') show('pause');
});

function show(next) {
  mode = next;
  for (const id of ['menu', 'pause', 'result', 'analysis']) $(id).hidden = id !== next;
  $('hud').hidden = $('cross').hidden = $('flash').hidden = next !== 'play';
  $('ammo').hidden = next !== 'play' || !S.gun;
  held.clear();
  if (next === 'pause') note('pause');
  if (next === 'play' && tape.events.at(-1)?.[0] === 'pause') note('resume');
  $('say').textContent = next === 'starting' ? 'Get ready' : '';
  if (next === 'menu') fillMenu();
  if (next === 'pause') $('resume').focus();
}

// ---------------------------------------------------------------- recording
// Keeps every mouse report, shot and target position, so a run can be saved to a file and analysed elsewhere.

const ABOUT = `Recording from a Valorant aim trainer, for analysing one player's mouse aim.
Times are ms from the start of the run, on one clock. The countdown is included: play starts at the first "spawn".
mouse: flat list of [ms since previous report, counts right, counts down] for every raw mouse report. Aim starts at yaw 0, pitch 0
and turns sens * 0.07 degrees per count (yaw + is right, pitch + is up). No report means the mouse was not moving.
events: ["spawn", t, id, x, y, z, radius, "bot" or "ball"], ["shot", t, yaw, pitch, result, target id, degrees of spread added by moving],
["died", t, id] (the target won: it shot the player first, finished defusing or got across), ["early", t] (a click ignored because the gun could not fire again yet),
["slow", t, ms] (a frame that took over 20 ms), ["flash", t, agent, x, y, z, 1 if it blinded the player or 0 if dodged], ["pause", t], ["resume", t].
A shot's yaw and pitch are the aim, before any bullet spread. Results: head (also any hit on a ball), body, miss, bait (shot at a fake peek),
or strayed (aim was on target, but gun spread sent the bullet wide). goal says what the drill asks for.
Positions are metres, x right, y up, -z forward. The eye is at 0, 1.6, 0 unless player moves it. radius is the head's or ball's.
paths: for moving targets, id: flat [t, x mm, y mm, z mm]. player: flat [t, x mm, z mm] in moving mode. covers: boxes with a centre and half sizes.
smokes: balls that block sight but not bullets.
Summary fields: level 0 to 2, hits are kills, landed includes hits that did not kill, ms is total time to kill, on is seconds on the ball in track,
flicks are [degrees needed, share of it covered by the first movement], picture is the size in pixels, fps the average frames a second.`;

const PROMPT = `This is a recording from a Valorant aim trainer. Analyse it with code instead of reading it line by line. The "about" text in the file explains the format.
First check that the aim rebuilt from the mouse data matches my recorded shots.
Then tell me in simple words:
- where my misses go: too far, too short or to the side
- whether I click too early
- how my short flicks compare with my long ones
- the one or two things to practise next
Only suggest a sensitivity change if my misses lean the same way across several runs.`;

const tapes = []; // the last 30 finished runs since the app was opened
let tape = null; // the run being recorded
const sinceStart = (ms) => Math.round(ms - tape.began);
const note = (what, ...details) => tape.events.push([what, sinceStart(performance.now()), ...details]);
const mm = (metres) => Math.round(metres * 1000);

function newTarget(previous, at = S.targets.length) {
  const t = S.drill.spawn(previous);
  t.id = tape.ids++;
  S.targets[at] = t;
  note('spawn', t.id, ...[t.x, t.y, t.z].map((v) => +v.toFixed(3)), t.r, t.bot ? 'bot' : 'ball');
}

function tapeFrame(now) {
  const t = sinceStart(now);
  if (t - tape.lastFrame < 8) return;
  tape.lastFrame = t;
  if (S.moving) tape.player.push(t, mm(EYE[0]), mm(EYE[2]));
  if (S.drill.move) for (const o of S.targets) (tape.paths[o.id] ??= []).push(t, mm(o.x), mm(o.y), mm(o.z));
}

// Edge hands over mouse movement once per frame; the coalesced list holds every report behind it.
// If the list does not add up to the movement the game used, the whole frame is recorded instead.
document.addEventListener('pointermove', (e) => {
  if (mode !== 'play') return;
  const reports = e.getCoalescedEvents(), sum = (axis) => reports.reduce((total, r) => total + r[axis], 0);
  const complete = sum('movementX') === e.movementX && sum('movementY') === e.movementY;
  for (const report of complete ? reports : [e]) {
    const t = sinceStart(report.timeStamp);
    tape.mouse.push(t - tape.lastMouse, report.movementX, report.movementY);
    tape.lastMouse = t;
  }
});

function offerTapes() {
  for (const button of document.querySelectorAll('.save')) {
    button.hidden = !tapes.length;
    button.textContent = `Save recording (${tapes.length} run${tapes.length > 1 ? 's' : ''})`;
  }
  for (const button of document.querySelectorAll('.prompt')) {
    button.hidden = !tapes.length;
    button.textContent = 'Copy Claude prompt';
  }
}

function saveTapes(e) {
  const link = document.createElement('a'), stamp = new Date().toLocaleString('sv').replace(/\D/g, '-');
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ about: ABOUT, runs: tapes })], { type: 'application/json' }));
  link.download = `aim-recording-${stamp}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  e.target.textContent = 'Saved to Downloads';
}
for (const button of document.querySelectorAll('.save')) button.onclick = saveTapes;
for (const button of document.querySelectorAll('.prompt')) button.onclick = () => navigator.clipboard.writeText(PROMPT).then(
  () => { button.textContent = 'Copied'; },
  () => { button.textContent = 'Copying was blocked'; },
);

// ---------------------------------------------------------------- playing

function step(dt) {
  S.t += dt;
  S.hurt -= dt;
  S.blind -= dt;
  if (S.moving) walk(dt);
  if (S.t < 0) {
    $('say').textContent = S.t < -2 ? `${S.drill.name}. ${S.drill.about}` : Math.ceil(-S.t);
    return;
  }
  if (!S.targets.length) {
    $('say').textContent = '';
    for (let i = 0; i < (S.drill.count ?? 1); i++) newTarget();
  }
  if (S.t > S.told) {
    S.told = undefined;
    $('say').textContent = '';
  }
  S.targets.forEach((t, i) => S.drill.move?.(t, dt, i));
  if (S.t >= S.limit) finish();
}

const held = new Set(); // keys that are down
const topSpeed = () => RUN * ((GUNS[S.gun]?.run ?? 0.8) / 0.8); // RUN is with a rifle, which every gun is measured against

// Speeds up and stops at a steady rate, fitted to Riot's test: under a quarter speed 0.110 s after letting
// go of the key and 0.104 s after tapping the opposite one. Speeding up is not published; it uses the same rate.
function walk(dt) {
  const side = held.has('KeyD') - held.has('KeyA'), ahead = held.has('KeyW') - held.has('KeyS');
  const top = topSpeed(), speed = (top * (held.has('ShiftLeft') ? WALK : 1)) / (Math.hypot(side, ahead) || 1);
  const wantX = speed * (side * Math.cos(yaw) + ahead * Math.sin(yaw));
  const wantZ = speed * (side * Math.sin(yaw) - ahead * Math.cos(yaw));
  const opposite = wantX * S.vx + wantZ * S.vz < 0;
  const share = Math.min(1, ((top / (opposite ? 0.139 : 0.15)) * dt) / (Math.hypot(wantX - S.vx, wantZ - S.vz) || 1));
  S.vx += (wantX - S.vx) * share;
  S.vz += (wantZ - S.vz) * share;
  EYE[0] = Math.max(-6, Math.min(6, EYE[0] + S.vx * dt));
  EYE[2] = Math.max(-4, Math.min(3, EYE[2] + S.vz * dt));
}

function reload() {
  const gun = GUNS[S.gun];
  if (S.t < 0 || S.t < S.reloaded || S.ammo === gun.mag) return;
  S.ammo = gun.mag;
  S.ready = S.reloaded = S.t + gun.reload;
}

// The first thing a bullet going this way meets.
function trace(dir) {
  const met = { part: '', target: null, stop: Infinity };
  for (const c of S.covers) met.stop = Math.min(met.stop, rayBox(dir, rel(c), c.half));
  for (const t of S.targets) {
    const head = rayBall(dir, rel(t), t.r);
    const { k = 1, base = 0 } = t; // k is the share of standing height, base the height of the ground under it
    const body = t.bot ? rayBall(dir, rel({ ...t, y: base + 1.05 * k }), 0.25, 0.4 * k) : Infinity;
    if (Math.min(head, body) < met.stop) Object.assign(met, { part: head < Infinity ? 'head' : 'body', target: t, stop: Math.min(head, body) });
  }
  return met;
}

function shoot(clicked) {
  if (S.t < 0 || S.track) return;
  if (S.t < S.ready) return void note('early');
  const gun = GUNS[S.gun];
  let dir = forward(yaw, pitch), aim = null, moved = 0;
  if (gun) {
    aim = trace(dir);
    moved = moveError(gun, Math.hypot(S.vx, S.vz) / topSpeed(), held.has('ShiftLeft'));
    S.heat = heat(S.heat, S.t - S.fired);
    // Bullets favour the middle when you stand still and fall evenly across the cone when you move.
    const off = RAD * (gun.first + (gun.max - gun.first) * S.heat + moved) * Math.random() ** (moved ? 0.5 : 1);
    const turnTo = pick(0, 2 * Math.PI);
    dir = forward(yaw + (off * Math.cos(turnTo)) / Math.cos(pitch), pitch + off * Math.sin(turnTo));
    if (moved) S.ran++;
    S.fired = S.t;
    S.ready = S.t + 1 / gun.rate;
    if (!S.endless && --S.ammo === 0) reload();
  }
  S.shots++;

  const foul = S.drill.foul?.();
  const { part, target: t, stop } = foul ? { part: '', target: null, stop: Infinity } : trace(dir);
  if (part === 'body') S.body++;
  tape.events.push(['shot', sinceStart(clicked), +(yaw / RAD).toFixed(3), +(pitch / RAD).toFixed(3), foul ? 'bait' : part || (aim?.part ? 'strayed' : 'miss'), t?.id ?? null, +moved.toFixed(2)]);
  // Without a gun only heads count. With one, bots have 150 health and take the gun's real damage.
  const damage = !part ? 0 : gun && t.bot ? damageAt(gun, stop, part) : part === 'head' ? HEALTH : 0;
  if (!damage) {
    if (foul) say(foul);
    else if (aim?.part) {
      S.spread++;
      say('On target, but the bullet strayed');
    } else if (!part && S.drill.still) judgeFlick();
    if (!part) mark(dir, stop);
    return play('miss');
  }
  S.landed++;
  if (part === 'head') S.heads++;
  t.health = (t.health ?? HEALTH) - damage;
  if (t.health > 0) return play('hurt');

  S.hits++;
  S.ms += (S.t - S.since) * 1000;
  if (S.drill.still && !S.moving) {
    const [x, y, z] = rel(t), to = [Math.atan2(x, -z), Math.atan2(y, Math.hypot(x, z))];
    const need = Math.hypot(to[0] - S.from[0], to[1] - S.from[1]) / RAD, gain = flickGain(S.path, S.from, to);
    if (gain !== null) S.flicks.push([+need.toFixed(1), +gain.toFixed(2)]);
  }
  S.path = [];
  S.since = S.t;
  S.from = [yaw, pitch];
  S.targets.splice(S.targets.indexOf(t), 1);
  newTarget(t);
  for (let i = 0; i < 10; i++) effects.push({ x: t.x, y: t.y, z: t.z, size: t.r * 0.45, v: [pick(-3, 3), pick(-1, 4), pick(-1, 3)], life: 0.35 });
  play('hit');
}

// Leaves a bullet mark on whatever was behind the target.
function mark(dir, stop) {
  if (stop === Infinity) {
    stop = Math.min(...dir.map((d, i) => {
      const [low, high] = [[-ROOM.x, ROOM.x], [ROOM.floor, ROOM.top], [ROOM.back, ROOM.front]][i];
      return ((d > 0 ? high : low) - EYE[i]) / d || Infinity;
    }));
  }
  marks = [...marks.slice(-11), { at: dir.map((d, i) => EYE[i] + d * stop), r: stop * 0.003 }];
}

// Did a missed flick go past the nearest target or stop short of it?
function judgeFlick() {
  const [offYaw, offPitch, , wantYaw, wantPitch] = S.targets.map((t) => {
    const [x, y, z] = rel(t), ty = Math.atan2(x, -z), tp = Math.atan2(y, Math.hypot(x, z));
    return [yaw - ty, pitch - tp, Math.hypot(yaw - ty, pitch - tp), ty - S.from[0], tp - S.from[1]];
  }).sort((a, b) => a[2] - b[2])[0];
  if (offYaw * wantYaw + offPitch * wantPitch > 0) S.long++;
  else S.short++;
}

document.addEventListener('mousemove', (e) => {
  if (mode !== 'play') return;
  yaw += turn(e.movementX, settings.sens);
  pitch = Math.max(-89 * RAD, Math.min(89 * RAD, pitch - turn(e.movementY, settings.sens)));
  if (S.drill.still && S.t >= 0) S.path.push([e.timeStamp, yaw, pitch]);
});
document.addEventListener('mousedown', (e) => {
  if (mode === 'play' && e.button === 0) shoot(e.timeStamp);
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.code === 'KeyW') e.preventDefault(); // crouch and forward in Valorant, but closes an Edge window
  if (mode === 'play') {
    if (!/^F\d/.test(e.key)) e.preventDefault();
    held.add(e.code);
  }
  if (e.code !== 'KeyR' || e.ctrlKey || e.repeat || !['play', 'pause', 'result'].includes(mode)) return;
  if (mode === 'play' && S.gun) reload();
  else restart();
});
document.addEventListener('keyup', (e) => held.delete(e.code));
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });

let audio;
// [wave, start pitch, end pitch, seconds, volume]; for noise, pitch is the playback speed.
const SOUNDS = {
  hit: ['triangle', 1500, 950, 0.09, 0.25],
  hurt: ['triangle', 520, 400, 0.06, 0.2],
  miss: ['sine', 170, 90, 0.06, 0.18],
  died: ['sawtooth', 130, 50, 0.22, 0.14],
  step: ['noise', 0.35, 0.12, 0.11, 0.9],
  tick: ['square', 1250, 1250, 0.04, 0.05],
  pop: ['noise', 1, 0.4, 0.25, 0.35],
  Breach: ['sawtooth', 70, 240, 0.45, 0.3],
  Vyse: ['triangle', 2600, 700, 0.35, 0.3],
  Phoenix: ['noise', 0.15, 0.6, 0.4, 0.6],
  Yoru: ['sine', 1900, 900, 0.3, 0.3],
  'KAY/O': ['square', 700, 980, 0.18, 0.12],
};
// at is where the sound comes from; without it, it plays in both ears.
function play(name, at) {
  if (!settings.sound) return;
  const [wave, from, to, length, volume] = SOUNDS[name], now = audio.currentTime, gain = audio.createGain();
  let source, pitch;
  if (wave === 'noise') {
    const buffer = audio.createBuffer(1, audio.sampleRate * length, audio.sampleRate);
    buffer.getChannelData(0).forEach((_, i, samples) => { samples[i] = pick(-1, 1); });
    source = new AudioBufferSourceNode(audio, { buffer });
    pitch = source.playbackRate;
  } else {
    source = new OscillatorNode(audio, { type: wave });
    pitch = source.frequency;
  }
  pitch.setValueAtTime(from, now);
  pitch.exponentialRampToValueAtTime(to, now + length);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + length);
  source.connect(gain);
  if (at) {
    const [x, y, z] = rel(at), c = Math.cos(yaw), n = Math.sin(yaw);
    gain.connect(new PannerNode(audio, { panningModel: 'HRTF', rolloffFactor: 0, positionX: x * c + z * n, positionY: y, positionZ: z * c - x * n })).connect(audio.destination);
  } else gain.connect(audio.destination);
  source.start(now);
  source.stop(now + length);
}

// ---------------------------------------------------------------- results

function finish() {
  const timed = S.limit < Infinity, key = keyOf(S.drill, S);
  const past = runs[key] ?? [], best = Math.max(0, ...past), points = score(S);
  if (timed) {
    runs[key] = [...past, points];
    save('runs', runs);
  }
  if (S.t > 10) {
    const { level, moving, gun, endless, shots, landed, heads, hits, died, body, long, short, spread, ran, on, flicks } = S;
    const entry = {
      at: new Date().toISOString(), drill: S.drill.id, level, moving, gun, endless, sens: settings.sens, dpi: settings.dpi,
      secs: Math.round(S.t), score: points, shots, landed, heads, hits, died, body, long, short, spread, ran,
      ms: Math.round(S.ms), on: +on.toFixed(1), flicks,
    };
    const { events, mouse, player, paths, frames } = tape;
    tapes.push({ ...entry, picture: [view.width, view.height], fps: Math.round(frames / S.t), goal: S.drill.about, covers: S.covers, smokes: S.smokes, events, mouse, player, paths });
    tapes.splice(0, tapes.length - 30);
    log.push(entry);
    log.splice(0, log.length - 500);
    save('log', log);
  }
  const result = { points, best, isBest: timed && points > best, drill: S.drill };

  if (warmup) {
    warmup.push(result);
    if (warmup.length < BASICS) return start(DRILLS[warmup.length], true);
  }
  show('result');
  offerTapes();
  document.exitPointerLock();
  $('result').inert = true; // swallow the last few clicks of the run
  setTimeout(() => { $('result').inert = false; $('again').focus(); }, 700);
  if (warmup) showWarmup();
  else showResult(result, timed ? runs[key] : []);
}

const rows = (pairs) => pairs.map(([name, value, note = '']) => `<tr><th scope="row">${name}<td>${value}<td>${note}`).join('');

const setupName = ({ level, moving, gun, endless }) => [LEVELS[level].toLowerCase(), moving && 'moving', gun && gun + (endless ? ' ∞' : '')].filter(Boolean).join(', ');

function showResult({ points, best, isBest, drill }, history) {
  $('result-title').textContent = [drill.name, setupName(S)].join(', ');
  $('points').textContent = points;
  $('versus').textContent = isBest ? (best ? `New best, up from ${best}` : 'First score set') : history.length ? `Best is ${best}` : 'Unlimited runs are not saved';
  const percent = Math.round(accuracy(S) * 100) + '%', misses = S.shots - S.landed;
  const why = [[!S.gun && S.body, 'on the body'], [S.spread, 'strayed'], [S.long, 'too far'], [S.short, 'short']].filter(([n]) => n).map((w) => w.join(' ')).join(', ');
  $('stats').innerHTML = rows(S.track ? [['On target', percent]] : [
    ['Hits', S.hits],
    ['Accuracy', percent],
    ['Time per hit', S.hits ? Math.round(S.ms / S.hits) + ' ms' : 'none'],
    ['Misses', misses, why],
    ...(S.gun ? [['Headshots', S.landed ? Math.round((S.heads / S.landed) * 100) + '%' : 'none', S.gun]] : []),
    ...(S.gun && S.moving ? [['Shot while moving', S.ran]] : []),
    ...(S.covers.length || S.died ? [[S.drill.lost ?? 'Times shot', S.died]] : []),
    ...(S.drill.rows?.(S) ?? []),
  ]);
  $('tip').textContent = tip(S);
  drawHistory(history.slice(-20));
}

function showWarmup() {
  $('result-title').textContent = `Warm-up done, ${setupName(settings)}`;
  $('points').textContent = warmup.reduce((sum, r) => sum + r.points, 0);
  $('versus').textContent = 'Total of all six drills';
  $('stats').innerHTML = rows(warmup.map((r) => [r.drill.name, r.points, r.isBest ? 'New best' : `Best ${r.best}`]));
  const ratio = (r) => r.points / Math.max(r.best, 1);
  const weakest = warmup.reduce((a, b) => (ratio(b) < ratio(a) ? b : a));
  $('tip').textContent = ratio(weakest) < 0.95 ? `${weakest.drill.name} was furthest below your best. Give it one more run.` : '';
  drawHistory([]);
}

function drawHistory(points) {
  const svg = $('history');
  svg.toggleAttribute('hidden', points.length < 2);
  $('history-note').textContent = '';
  if (points.length < 2) return;
  const W = 400, H = 90, low = Math.min(...points), span = Math.max(...points) - low || 1;
  const at = points.map((p, i) => [6 + (i * (W - 12)) / (points.length - 1), H - 8 - ((p - low) / span) * (H - 16)]);
  svg.setAttribute('aria-label', `Last ${points.length} scores, oldest first: ${points.join(', ')}`);
  svg.innerHTML = `<polyline points="${at.join(' ')}"/><circle r="5"/>`;
  const mark = (i) => {
    svg.lastChild.setAttribute('cx', at[i][0]);
    svg.lastChild.setAttribute('cy', at[i][1]);
    const ago = points.length - 1 - i;
    $('history-note').textContent = `${ago ? `${ago} run${ago > 1 ? 's' : ''} ago` : 'This run'}: ${points[i]}`;
  };
  svg.onpointermove = (e) => {
    const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) / box.width;
    mark(Math.max(0, Math.min(points.length - 1, Math.round(x * (points.length - 1)))));
  };
  svg.onpointerleave = () => mark(points.length - 1);
  mark(points.length - 1);
}

// ---------------------------------------------------------------- analysis

function showAnalysis() {
  show('analysis');
  offerTapes();
  const { sens, dpi } = settings, { count, mid, next } = judgeSens(log, sens, dpi);
  const edpi = Math.round(sens * dpi), landing = mid && `Your wide flicks cover ${Math.round(mid * 100)}% of the distance before you correct`;
  const [verdict, reason] = !mid
    ? ['Not enough flicks yet', `${count} of ${FLICKS_NEEDED} wide flicks recorded at ${sens} and ${dpi} DPI. Play Grid and Flick standing still; two warm-ups are usually enough. Until then, keep ${sens}.`]
    : next === sens ? [`Keep ${sens}`, `${landing}. That is close enough that a change would cost you more than it gains.`]
    : next < sens ? [`Try lowering it to ${next}`, `${landing}, so you overshoot and pull back. Change it here and in Valorant, then give it a week.`]
    : [`Try raising it to ${next}`, `${landing}, so most flicks need a second push. Change it here and in Valorant, then give it a week.`];
  $('verdict').textContent = verdict;
  $('reason').textContent = reason;
  $('range').textContent = `You are at ${edpi} eDPI (sensitivity times DPI), ${edpi < 200 ? 'lower than' : edpi > 400 ? 'higher than' : 'inside'} the 200 to 400 most Valorant pros use.`;

  const found = findings(log);
  $('findings').innerHTML = found.map((f) => `<li><h3>${f.title}</h3><p>${f.why} ${f.fix}</p><button class="plain" data-drill="${f.drill}">Play ${DRILLS.find((d) => d.id === f.drill).name}</button>`).join('')
    || `<li><p>${log.length ? 'Nothing stands out in your recent runs. Keep playing, or move up a level.' : 'No runs recorded yet. Play one warm-up and come back.'}</p>`;

  const mean = (list) => Math.round(list.reduce((a, b) => a + b, 0) / list.length);
  $('progress-title').textContent = `Scores, ${setupName(settings)}`;
  $('progress').innerHTML = '<tr><th scope="col">Drill<th scope="col">Runs<th scope="col">Best<th scope="col">Last 5<th scope="col">5 before' + DRILLS.filter((d, i) => i < BASICS || runs[keyOf(d, settings)]).map((d) => {
    const past = runs[keyOf(d, settings)] ?? [], before = past.slice(-10, -5);
    return `<tr><th scope="row">${d.name}<td>${past.length}<td>${past.length ? Math.max(...past) : ''}<td>${past.length ? mean(past.slice(-5)) : ''}<td>${before.length ? mean(before) : ''}`;
  }).join('');
}
$('findings').addEventListener('click', (e) => {
  const id = e.target.dataset.drill;
  if (id) start(DRILLS.find((d) => d.id === id));
});

// ---------------------------------------------------------------- menu

$('drills').innerHTML = DRILLS.map((d, i) => `<li><button data-drill="${i}"><b>${d.name}</b><span>${d.about}</span><output></output></button>`).join('');
$('drills').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) start(DRILLS[button.dataset.drill]);
});
$('warmup').onclick = startWarmup;
$('quit').onclick = () => window.close();
$('resume').onclick = resume;
$('restart').onclick = $('again').onclick = restart;
$('to-menu').onclick = $('leave').onclick = () => show('menu');
$('analyse').onclick = showAnalysis;
$('end').onclick = () => (S.limit === Infinity && S.t > 0 ? finish() : show('menu'));

function fillMenu() {
  EYE[0] = EYE[2] = 0;
  setRoom();
  $('warmup').hidden = !!settings.tab;
  document.querySelectorAll('#drills li').forEach((el, i) => { el.hidden = i >= BASICS !== !!settings.tab; });
  document.querySelectorAll('#drills output').forEach((el, i) => {
    const past = runs[keyOf(DRILLS[i], settings)];
    el.textContent = past ? `Best ${Math.max(...past)}` : '';
  });
  const gun = GUNS[settings.gun];
  $('gun-note').textContent = gun
    ? `Strays up to ${gun.first}° on the first bullet and ${gun.max}° when tapping fast${settings.moving ? `, plus ${gun.walk}° walking or ${gun.moving}° running` : ''}. One bullet per click.`
    : settings.moving ? 'Without a gun, shots stay perfect even while you run.' : '';
  $('endless-row').hidden = !gun;
  $('keys').textContent = `In a drill: Esc pauses${!gun ? ', R restarts' : settings.endless ? '' : ', R reloads'}.${settings.moving ? ' WASD moves, left Shift walks.' : ''}`;
  const inTab = matchMedia('(display-mode: browser)').matches;
  $('tab-note').hidden = !inTab;
  $('quit').hidden = inTab; // a page may not close a normal tab
  $('distance').textContent = `${cm360(settings.sens, settings.dpi).toFixed(1)} cm of mouse travel for a full turn`;
  $('warn').textContent = raw ? '' : 'Your browser is not giving raw mouse input, so sensitivity will not match Valorant. Use Chrome or Edge on a computer.';
}

for (const [id, low, high] of [['sens', 0.001, 10], ['dpi', 50, 50000]]) {
  $(id).value = settings[id];
  $(id).addEventListener('input', () => {
    const value = Number($(id).value.replace(',', '.')), ok = value >= low && value <= high;
    $(id).setAttribute('aria-invalid', !ok);
    if (!ok) return;
    settings[id] = value;
    save('settings', settings);
    fillMenu();
  });
  $(id).addEventListener('change', () => { $(id).value = settings[id]; $(id).removeAttribute('aria-invalid'); });
}

function drawCrosshair() {
  const c = parseCrosshair(settings.code || CROSSHAIR), size = 220;
  for (const canvas of [$('cross'), $('preview')]) {
    canvas.width = canvas.height = size;
    canvas.style.width = size / devicePixelRatio + 'px'; // true pixels at any Windows display scale, as in Valorant
    const g = canvas.getContext('2d'), mid = size / 2;
    const bar = (x, y, w, h, alpha) => {
      if (!w || !h) return;
      [x, y] = [Math.floor(mid + x), Math.floor(mid + y)];
      g.globalAlpha = c.outlineAlpha;
      g.fillStyle = '#000';
      if (c.outline) g.fillRect(x - c.outline, y - c.outline, w + 2 * c.outline, h + 2 * c.outline);
      g.globalAlpha = alpha;
      g.fillStyle = c.color;
      g.fillRect(x, y, w, h);
    };
    for (const l of c.lines) if (l.show) {
      bar(-l.offset - l.length, -l.width / 2, l.length, l.width, l.alpha);
      bar(l.offset, -l.width / 2, l.length, l.width, l.alpha);
      bar(-l.width / 2, -l.offset - l.height, l.width, l.height, l.alpha);
      bar(-l.width / 2, l.offset, l.width, l.height, l.alpha);
    }
    bar(-c.dot / 2, -c.dot / 2, c.dot, c.dot, c.dotAlpha);
  }
}
$('code').value = settings.code;
$('code').addEventListener('input', () => {
  const code = $('code').value.trim(), ok = !code || parseCrosshair(code) !== null;
  $('code').setAttribute('aria-invalid', !ok);
  $('code-note').textContent = ok ? '' : 'That is not a crosshair profile code. In Valorant: Settings, Crosshair, Export Profile Code.';
  if (!ok) return;
  settings.code = code;
  save('settings', settings);
  drawCrosshair();
});

for (const [name, get, set] of [
  ['tab', () => +settings.tab, (v) => (settings.tab = +v)],
  ['level', () => settings.level, (v) => (settings.level = +v)],
  ['timed', () => +settings.timed, (v) => (settings.timed = v === '1')],
  ['moving', () => +settings.moving, (v) => (settings.moving = v === '1')],
]) {
  for (const input of document.getElementsByName(name)) {
    input.checked = +input.value === get();
    input.onchange = () => { set(input.value); save('settings', settings); fillMenu(); };
  }
}
$('gun').innerHTML = '<option value="">None, every shot is perfect' + Object.keys(GUNS).map((name) => `<option>${name}`).join('');
$('gun').value = settings.gun;
$('gun').onchange = () => { settings.gun = $('gun').value; save('settings', settings); fillMenu(); };
for (const name of ['sound', 'endless']) {
  $(name).checked = settings[name];
  $(name).onchange = () => { settings[name] = $(name).checked; save('settings', settings); fillMenu(); };
}

// ---------------------------------------------------------------- frame

const YELLOW = [1, 0.8, 0.16], DARK = [0.15, 0.19, 0.21], SHADE = [0.2, 0.24, 0.26], WHITE = [1, 1, 1], CONCRETE = [0.74, 0.77, 0.75];
const IDLE = [place(-9, 9), place(4, 13), place(-22, 16), place(17, 11), place(-3, 21), place(12, 24)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function putTarget(t) {
  put('ball', t.x, t.y, t.z, t.r, t.r, t.r, t.on ? WHITE : YELLOW);
  if (!t.bot) return;
  const { k = 1, base = 0 } = t;
  put('dummy', t.x, base, t.z, 1, k, 0.8, DARK);
  put('ball', t.x, base + 0.006, t.z, 0.42, 0.002, 0.42, SHADE, FLAT);
}

function drawHud() {
  const left = S.limit === Infinity ? Math.max(0, S.t) : Math.min(S.limit, Math.ceil(S.limit - Math.max(0, S.t)));
  const texts = {
    time: `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`,
    tally: S.track ? '' : `Hits ${S.hits}`,
    accuracy: S.shots + S.died || S.on ? Math.round(accuracy(S) * 100) + '%' : '',
  };
  for (const id in texts) if ($(id).textContent !== texts[id]) $(id).textContent = texts[id];
  $('hurt').hidden = S.hurt <= 0;
  const white = Math.min(1, Math.max(0, S.blind)).toFixed(2); // the last second of a flash fades out, as in Valorant
  if ($('flash').style.opacity !== white) $('flash').style.opacity = white;
  const ammo = S.t < S.reloaded ? 'Reloading' : S.endless ? `${S.gun} ∞` : `${S.gun} ${S.ammo}/${GUNS[S.gun]?.mag}`;
  if ($('ammo').textContent !== ammo) $('ammo').textContent = ammo;
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (mode === 'play') {
    if (S.targets.length) tape.frames++;
    if (dt > 0.02) note('slow', Math.round(dt * 1000));
    step(dt);
    drawHud();
    tapeFrame(now);
  }
  putRoom();
  if (mode === 'menu' || mode === 'analysis') {
    IDLE.forEach(putTarget);
    return draw(calm.matches ? 0 : 0.06 * Math.sin(now / 4000), 0);
  }
  S.targets.forEach(putTarget);
  for (const c of S.covers) put('box', c.x, c.y, c.z, ...c.half.map((h) => 2 * h), CONCRETE);
  S.drill.show?.();
  for (const m of marks) put('ball', ...m.at, m.r, m.r, m.r, DARK, FLAT);
  effects = effects.filter((e) => (e.life -= dt) > 0);
  for (const e of effects) {
    e.v[1] -= 12 * dt;
    [e.x, e.y, e.z] = [e.x + e.v[0] * dt, e.y + e.v[1] * dt, e.z + e.v[2] * dt];
    const s = (e.size * e.life) / 0.35;
    put('box', e.x, e.y, e.z, s, s, s, YELLOW);
  }
  draw(yaw, pitch);
}

drawCrosshair();
addEventListener('resize', drawCrosshair);
show('menu');
requestAnimationFrame(frame);
