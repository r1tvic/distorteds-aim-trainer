// Run with: node test.js
const assert = require('assert');
const a = require('./aim.js');
const near = (x, y, eps = 1e-3) => assert(Math.abs(x - y) < eps, `${x} should be about ${y}`);

// Sensitivity: Valorant turns 0.07 degrees per count at sensitivity 1.
near(a.turn(1000, 0.4) / a.RAD, 28);
near(a.cm360(0.4, 800), 40.82, 0.01);
near((a.cm360(0.28, 1600) / 2.54) * 1600 * 0.28 * 0.07, 360); // that distance really is one full turn

// Field of view: 103 degrees across, 70.5 degrees down on a 16:9 picture.
near((2 * Math.atan(1 / a.ZOOM_X)) / a.RAD, 103);
near((2 * Math.atan(1 / a.ZOOM_Y)) / a.RAD, 70.53, 0.01);

// On screen or not decides whether a flash blinds you: 51.5 degrees to the side, 35.3 up, and never behind.
const at = (yaw, pitch) => a.forward(yaw * a.RAD, pitch * a.RAD);
for (const look of [0, 200]) {
  const sees = (yaw, pitch) => a.onScreen(at(look + yaw, pitch), look * a.RAD, 0);
  assert.deepEqual([sees(0, 0), sees(51.4, 0), sees(-51.6, 0), sees(0, 35.2), sees(0, -35.4), sees(180, 0)], [true, true, false, true, false, false]);
}

// Hits: the edge of a ball is the edge of the hitbox, and cover stops the bullet first.
const edge = Math.asin(0.13 / 10);
assert(a.rayBall(a.forward(edge * 0.99, 0), [0, 0, -10], 0.13) < 10);
assert.equal(a.rayBall(a.forward(edge * 1.01, 0), [0, 0, -10], 0.13), Infinity);
assert.equal(a.rayBall(a.forward(0, 0), [0, 0, 10], 0.13), Infinity); // behind you
near(a.rayBox(a.forward(0, 0), [0, 0, -9], [0.8, 1, 0.2]), 8.8);
assert.equal(a.rayBox(a.forward(0.2, 0), [0, 0, -9], [0.8, 1, 0.2]), Infinity);

// Crosshair codes.
const x = a.parseCrosshair('0;s;1;P;c;8;u;12AB34FF;h;0;d;1;z;3;0l;4;0v;7;0g;1;0o;2;0a;1;0f;0;1b;0;S;c;0;o;1');
assert.deepEqual([x.color, x.outline, x.dot, x.lines[1].show], ['#12AB34', 0, 3, false]);
assert.deepEqual(x.lines[0], { show: true, width: 2, length: 4, height: 7, offset: 2, alpha: 1 });
assert.equal(a.parseCrosshair('0;P;c;5;0l;4').color, '#00ffff');
assert.equal(a.parseCrosshair('0').lines[0].length, 6); // the game's default crosshair
for (const bad of ['', 'hello', '0;P;c', '0;P;c;<b>']) assert.equal(a.parseCrosshair(bad), null, bad);

// Score rewards speed and precision together; a death counts as a miss.
const run = { shots: 50, landed: 40, hits: 40, died: 0, body: 0, long: 0, short: 0, spread: 0, ran: 0, level: 1 };
assert.equal(a.score(run), 320);
assert.equal(a.score({ ...run, died: 50 }), 160);
assert.equal(a.score({ track: true, t: 60, on: 45 }), 750);
assert.equal(a.score({ ...run, shots: 0, landed: 0, hits: 0 }), 0);
assert.match(a.tip({ ...run, landed: 30, long: 15, short: 5 }), /past the target/);
assert.match(a.tip({ ...run, landed: 30, long: 5, short: 15 }), /stop short/);
assert.match(a.tip({ ...run, body: 8 }), /body/);

// Guns: first bullet when still, the full penalty at full speed, nothing below the dead zone.
const { Vandal, Phantom, Sheriff } = a.GUNS;
assert.deepEqual([a.moveError(Vandal, 1, false), a.moveError(Vandal, 0.61, true), a.moveError(Vandal, 0.27, false)], [6, 3, 0]);
assert(a.moveError(Vandal, 0.9, true) > 3); // holding walk does not help until you have slowed down
assert.equal(a.heat(0.8, 0.5), 0);
near([1, 2, 3, 4, 5, 6].reduce((h) => a.heat(h, 0.1), 0), 1);
assert(a.damageAt(Phantom, 15, 'head') >= 150 && a.damageAt(Phantom, 25, 'head') < 150);
assert(a.damageAt(Sheriff, 60, 'body') === 50);

// Flicks: one smooth movement to `gain` of a 20 degree flick, a pause, then a correction onto the target.
const flick = (gain, pause = 60) => {
  const path = [], smooth = (u) => 10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5, deg = 20 * a.RAD;
  for (let ms = 0; ms <= 200; ms += 4) path.push([ms, deg * gain * smooth(ms / 200), 0]);
  for (let ms = 0; ms <= 100; ms += 4) path.push([200 + pause + ms, deg * (gain + (1 - gain) * smooth(ms / 100)), 0]);
  return a.flickGain(path, [0, 0], [deg, 0]);
};
for (const gain of [0.7, 0.95, 1, 1.15]) { near(flick(gain), gain, 0.03); near(flick(gain, 4), gain, 0.03); }
assert.equal(a.flickGain([], [0, 0], [1, 0]), null);

// Sensitivity advice: silent without data, steady when flicks land, never more than 10% at a time.
const log = (gain, more) => [{ moving: false, sens: 0.28, dpi: 1000, flicks: Array.from({ length: 220 }, (_, i) => [20, gain + (i % 5 - 2) / 50]), ...more }];
assert.equal(a.judgeSens(log(1.2, { sens: 0.3 }), 0.28, 1000).mid, undefined);
assert.equal(a.judgeSens(log(1.2, { moving: true }), 0.28, 1000).mid, undefined);
assert.equal(a.judgeSens(log(0.96), 0.28, 1000).next, 0.28);
assert.equal(a.judgeSens(log(1.07), 0.28, 1000).next, 0.262);
assert.equal(a.judgeSens(log(1.4), 0.28, 1000).next, 0.252);
assert.equal(a.judgeSens(log(0.7), 0.28, 1000).next, 0.308);

// Findings: the worst problem comes first, and a clean log has none.
const logged = { drill: 'flick', gun: '', shots: 100, landed: 88, hits: 88, died: 0, body: 2, spread: 0, ran: 0, on: 0, secs: 60 };
assert.deepEqual(a.findings([]), []);
assert.deepEqual(a.findings([logged]), []);
const bad = a.findings([{ ...logged, landed: 70 }, { ...logged, drill: 'peek', hits: 10, died: 40 }]);
assert.deepEqual(bad.map((f) => f.drill), ['peek', 'flick']);
assert.match(a.findings([{ ...logged, gun: 'Vandal', ran: 50 }])[0].title, /Stop before/);

console.log('ok');
