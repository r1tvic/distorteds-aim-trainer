'use strict';
// Draws the range with WebGL2: every object is an instance of a ball, a box or a target dummy.

const EYE = [0, 1.6, 0]; // moves when the player does
const ROOM = { x: 18, floor: 0, top: 7, back: -32, front: 4 }; // some drills move the back and front walls

const view = document.getElementById('view');
const gl = view.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
if (!gl) {
  document.body.textContent = 'This PC could not start 3D graphics (WebGL2). Turn on hardware acceleration in your browser and update the graphics driver.';
  throw new Error('WebGL2 unavailable');
}
view.addEventListener('webglcontextlost', () => location.reload());

const LIT = 0, WALL = 1, FLAT = 2;

const program = gl.createProgram();
for (const [type, source] of [
  [gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec3 p; layout(location=1) in vec3 n;
    layout(location=2) in vec3 at; layout(location=3) in vec3 size; layout(location=4) in vec4 tint;
    uniform vec3 eye, right, up, fwd; uniform vec2 zoom;
    out vec3 W, N; flat out vec4 T;
    void main() {
      W = at + p * size; N = n / size; T = tint;
      vec3 v = W - eye; float d = dot(fwd, v);
      gl_Position = vec4(dot(right, v) * zoom.x, dot(up, v) * zoom.y, 1.002 * d - .2002, d);
    }`],
  [gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    in vec3 W, N; flat in vec4 T; uniform vec3 eye; out vec4 color;
    void main() {
      vec3 c = T.rgb, n = normalize(N);
      if (T.a < 1.5) c *= .62 + .3 * max(dot(n, normalize(vec3(.35, .8, .5))), 0.) + .14 * n.y;
      if (T.a > .5 && T.a < 1.5) {
        vec2 uv = (abs(n.y) > .5 ? W.xz : abs(n.x) > .5 ? W.zy : W.xy) / 2.;
        vec2 g = abs(fract(uv - .5) - .5) / fwidth(uv);
        c *= 1. - .13 * (1. - min(min(g.x, g.y), 1.));
        if (abs(n.y) < .5 && W.y < 1.) c *= .82;
      }
      if (T.a < 1.5) c = mix(c, vec3(.60, .68, .70), .45 * smoothstep(8., 40., distance(W, eye)));
      color = vec4(c, 1);
    }`],
]) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  gl.attachShader(program, shader);
}
gl.linkProgram(program);
gl.useProgram(program);
gl.enable(gl.DEPTH_TEST);
const uniform = Object.fromEntries(
  ['eye', 'right', 'up', 'fwd', 'zoom'].map((name) => [name, gl.getUniformLocation(program, name)]),
);

// Spins a [radius, height] outline around the vertical axis.
function lathe(outline, seg = 32) {
  const v = [], idx = [];
  outline.forEach(([r, y], i) => {
    const a = outline[Math.max(i - 1, 0)], b = outline[Math.min(i + 1, outline.length - 1)];
    const dr = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dr, dy) || 1;
    for (let s = 0; s <= seg; s++) {
      const c = Math.cos((s / seg) * 2 * Math.PI), n = Math.sin((s / seg) * 2 * Math.PI);
      v.push(r * c, y, r * n, (dy / len) * c, -dr / len, (dy / len) * n);
      if (i && s < seg) {
        const q = i * (seg + 1) + s, o = q - seg - 1;
        idx.push(o, q, o + 1, o + 1, q, q + 1);
      }
    }
  });
  return { v, idx };
}

function cube() {
  const v = [], idx = [];
  for (let axis = 0; axis < 3; axis++) for (const side of [-0.5, 0.5]) {
    const base = v.length / 6;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      const p = [], n = [0, 0, 0];
      p[axis] = side; p[(axis + 1) % 3] = a; p[(axis + 2) % 3] = b;
      n[axis] = side * 2;
      v.push(...p, ...n);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { v, idx };
}

const circle = Array.from({ length: 21 }, (_, i) => {
  const a = (i / 20 - 0.5) * Math.PI;
  return [Math.cos(a), Math.sin(a)];
});
const dummy = [
  [0, 0], [0.24, 0], [0.24, 0.03], [0.05, 0.06], [0.05, 0.66], [0.14, 0.7], [0.19, 0.8],
  [0.22, 1], [0.26, 1.22], [0.25, 1.32], [0.17, 1.39], [0.07, 1.43], [0.06, 1.5],
];

const shapes = {};
for (const [name, { v, idx }] of Object.entries({ ball: lathe(circle), box: cube(), dummy: lathe(dummy) })) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  [[2, 3, 0], [3, 3, 12], [4, 4, 24]].forEach(([at, size, offset]) => {
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 40, offset);
    gl.vertexAttribDivisor(at, 1);
  });
  for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
  shapes[name] = { vao, buffer, count: idx.length, list: [] };
}

const put = (shape, x, y, z, w, h, d, [r, g, b], kind = LIT) =>
  shapes[shape].list.push(x, y, z, w, h, d, r, g, b, kind);

function putRoom() {
  const { x, top, back, front } = ROOM, mid = (back + front) / 2, deep = front - back;
  const wall = [0.52, 0.6, 0.62];
  put('box', 0, -0.05, mid, 2 * x, 0.1, deep, [0.33, 0.39, 0.41], WALL);
  put('box', 0, top + 0.05, mid, 2 * x, 0.1, deep, [0.4, 0.46, 0.48], WALL);
  put('box', 0, top / 2, back - 0.05, 2 * x, top, 0.1, wall, WALL);
  put('box', 0, top / 2, front + 0.05, 2 * x, top, 0.1, wall, WALL);
  put('box', -x - 0.05, top / 2, mid, 0.1, top, deep, wall, WALL);
  put('box', x + 0.05, top / 2, mid, 0.1, top, deep, wall, WALL);
  for (let z = front - 8; z > back; z -= 7) put('box', 0, top - 0.03, z, 22, 0.05, 0.35, [0.95, 0.97, 0.94], FLAT);
  for (const z of [-10, -20]) put('box', 0, 0.004, z, 2 * x, 0.004, 0.08, [0.62, 0.68, 0.68], FLAT);
}

function draw(yaw, pitch) {
  // Always a 16:9 picture, with black bars if the window is another shape, as Valorant's Letterbox does.
  const w = Math.min(innerWidth, (innerHeight * 16) / 9), scale = devicePixelRatio;
  const pw = Math.round(w * scale), ph = Math.round(((w * 9) / 16) * scale);
  if (view.width !== pw || view.height !== ph) {
    view.width = pw;
    view.height = ph;
    view.style.width = pw / scale + 'px';
    view.style.height = ph / scale + 'px';
    gl.viewport(0, 0, pw, ph);
  }
  const f = forward(yaw, pitch);
  gl.uniform3f(uniform.eye, ...EYE);
  gl.uniform3f(uniform.fwd, ...f);
  gl.uniform3f(uniform.right, Math.cos(yaw), 0, Math.sin(yaw));
  gl.uniform3f(uniform.up, -Math.sin(yaw) * f[1], Math.cos(pitch), Math.cos(yaw) * f[1]);
  gl.uniform2f(uniform.zoom, ZOOM_X, ZOOM_Y);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  for (const s of Object.values(shapes)) {
    if (!s.list.length) continue;
    gl.bindVertexArray(s.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.list), gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, s.count, gl.UNSIGNED_SHORT, 0, s.list.length / 10);
    s.list.length = 0;
  }
}
