// Live hero scene: raw WebGL2, no libraries.
// Thousands of voxel cubes in one instanced draw call, morphing between four sculptures on the GPU,
// plus a shadow pass and a floor that catches the shadow. The HUD shows measured numbers.
(() => {
  const canvas = document.getElementById('scene');
  const hero = document.getElementById('hero');
  if (!canvas || !hero) return;
  const fallback = () => document.documentElement.classList.add('no-gl');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });
  if (!gl) { fallback(); return; }

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const small = window.matchMedia('(max-width: 960px)');

  // ---------- Signed distance helpers ----------
  const { abs, max, min, hypot, sin, cos, tan, PI } = Math;
  const box = (x, y, z, a, b, c, r) => {
    const i = abs(x) - a + r, j = abs(y) - b + r, k = abs(z) - c + r;
    return hypot(max(i, 0), max(j, 0), max(k, 0)) + min(max(i, j, k), 0) - r;
  };
  const rod = (x, y, z, a, b, r) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], p = [x - a[0], y - a[1], z - a[2]];
    const t = max(0, min(1, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
    return hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - r;
  };
  const ball = (x, y, z, c, r) => hypot(x - c[0], y - c[1], z - c[2]) - r;

  // Palette slots: 0 white, 1 dark violet, 2 lime, 3 lavender
  const nodes = [[0, 1.75, 0.2], [1.72, 0.62, 0.45], [1.2, -1.35, -0.3], [-0.95, -1.5, 0.45], [-1.8, 0.35, -0.2], [0.15, 0.1, -1.8]];
  const bolt = [[13, 2], [4, 14], [11, 14], [10, 22], [19, 10], [12, 10]].map(([x, y]) => [(x - 11.5) / 5.1, (12 - y) / 5.1]);
  const inBolt = (x, y) => {
    let inside = false;
    for (let i = 0, j = bolt.length - 1; i < bolt.length; j = i++) {
      const [xi, yi] = bolt[i], [xj, yj] = bolt[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  const SHAPES = {
    vr: {
      step: 0.082, yaw: -0.62, pitch: 0.12, size: [2, 1.5, 2.4],
      solid(x, y, z) {
        z -= 0.55;
        const visor = max(box(x, y, z - 0.35, 1.42, 0.78, 0.52, 0.4), 0.42 - hypot(x, y + 0.98));
        const ring = hypot(x / 1.3, (z + 1) / 1.5);
        const strap = max(abs(ring - 1) * 1.3 - 0.075, abs(y + 0.02) - 0.23, z - 0.1);
        const over = max(abs(hypot((z + 1) / 1.5, (y - 0.05) / 1.28) - 1) * 1.3 - 0.07, abs(x) - 0.2, -y);
        return min(visor, strap, over, box(x, y, z + 2.48, 0.42, 0.34, 0.14, 0.1)) < 0;
      },
      color(x, y, z) {
        if (z > 1.2) for (const c of [-0.66, 0, 0.66]) if (abs(x - c) < 0.15 && abs(y - 0.06) < 0.36) return 2;
        return z < 0.62 ? 3 : 0;
      },
    },
    net: {
      step: 0.08, yaw: 0.5, pitch: 0.1, size: [2.4, 2.3, 2.4],
      solid(x, y, z) {
        x *= 1.1; y = (y - 0.16) * 1.1; z *= 1.1; // a little smaller and higher, clear of the buttons
        let d = ball(x, y, z, [0, 0, 0], 0.74);
        nodes.forEach((n, i) => { d = min(d, ball(x, y, z, n, 0.42), rod(x, y, z, [0, 0, 0], n, 0.085), i < 5 ? rod(x, y, z, n, nodes[(i + 1) % 5], 0.06) : 9); });
        return d < 0;
      },
      color(x, y, z) {
        x *= 1.1; y = (y - 0.16) * 1.1; z *= 1.1;
        if (hypot(x, y, z) < 0.86) return 2;
        return nodes.some((n) => ball(x, y, z, n, 0.52) < 0) ? 0 : 3;
      },
    },
    pad: {
      step: 0.08, yaw: -0.38, pitch: 0.42, size: [2.3, 1.7, 0.9],
      solid(x, y, z) {
        const m = abs(x);
        const shell = min(box(x, y - 0.25, z, 1.45, 0.72, 0.34, 0.3), rod(m, y, z, [1.35, 0.2, 0], [1.72, -1.05, 0.05], 0.46), box(m - 1.05, y - 0.98, z + 0.08, 0.42, 0.16, 0.2, 0.1));
        const stick = max(hypot(m - 0.58, y + 0.2) - 0.3, abs(z - 0.42) - 0.24);
        const cross = max(min(max(abs(x + 1.12) - 0.12, abs(y - 0.42) - 0.33), max(abs(x + 1.12) - 0.33, abs(y - 0.42) - 0.12)), abs(z - 0.32) - 0.16);
        let d = min(shell, stick, cross);
        for (const [a, b] of [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) d = min(d, max(hypot(x - 1.12 - a, y - 0.42 - b) - 0.13, abs(z - 0.34) - 0.16));
        return d < 0;
      },
      color(x, y, z) {
        if (z > 0.3) {
          if (hypot(x - 1.12, y - 0.42) < 0.42 && z > 0.36) return 2;
          if (hypot(abs(x) - 0.58, y + 0.2) < 0.36 || (abs(x + 1.12) < 0.36 && abs(y - 0.42) < 0.36 && z > 0.36)) return 1;
        }
        return y > 0.86 ? 3 : 0;
      },
    },
    bolt: {
      step: 0.084, yaw: -0.5, pitch: 0.06, size: [1.7, 2.1, 0.5],
      solid: (x, y, z) => abs(z) < 0.38 && inBolt(x, y),
      color: (x, y, z) => (abs(z) < 0.3 ? 0 : 2),
    },
  };
  const NAMES = Object.keys(SHAPES);

  // Small seeded generator, so the scene is the same on every visit
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // Keep only cubes with an open side: the inside of a solid is never seen
  function voxelise({ step, size, solid, color }, scale) {
    const h = step * scale, n = size.map((s) => Math.ceil(s / h)), out = [];
    const at = (i, j, k) => solid(i * h, j * h, k * h);
    for (let i = -n[0]; i <= n[0]; i++) for (let j = -n[1]; j <= n[1]; j++) for (let k = -n[2]; k <= n[2]; k++) {
      if (!at(i, j, k)) continue;
      if (at(i + 1, j, k) && at(i - 1, j, k) && at(i, j + 1, k) && at(i, j - 1, k) && at(i, j, k + 1) && at(i, j, k - 1)) continue;
      out.push([i * h, j * h, k * h, h * 0.93, color(i * h, j * h, k * h)]);
    }
    return out.sort((a, b) => (a[1] - b[1]) + (a[0] - b[0]) * 0.35);
  }

  const detail = small.matches ? 1.1 : 0.8;
  const sets = NAMES.map((k) => voxelise(SHAPES[k], detail));
  const COUNT = max(...sets.map((s) => s.length)) + 90;
  const buffers = sets.map((set) => {
    const pos = new Float32Array(COUNT * 4), col = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      // Spread the shorter lists over all cubes; the spares drift around the sculpture or hide
      const real = i < set.length;
      const v = real ? set[i] : null;
      if (v) { pos.set(v.slice(0, 4), i * 4); col[i] = v[4]; continue; }
      const drift = i >= COUNT - 90, a = rnd() * PI * 2, r = 2.1 + rnd() * 1.2;
      pos.set([cos(a) * r, (rnd() - 0.45) * 4.4, sin(a) * r * 0.7, drift ? 0.03 + rnd() * 0.06 : 0], i * 4);
      col[i] = rnd() < 0.4 ? 2 : 3;
    }
    return { pos: upload(pos), col: upload(col) };
  });
  const rand = upload(Float32Array.from({ length: COUNT * 3 }, rnd));

  function upload(data) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }

  // ---------- Shaders ----------
  const VERT = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
  layout(location=2) in vec4 iA; layout(location=3) in vec4 iB; layout(location=4) in vec3 iR;
  layout(location=5) in float cA; layout(location=6) in float cB;
  uniform mat4 uVP, uLight; uniform mat3 uRot; uniform float uT, uTime; uniform vec3 uPtr; uniform vec4 uWave; uniform bool uDepth; uniform int uDrift;
  uniform vec3 uPal[4];
  out vec3 vN, vC, vP, vF; out vec4 vL;
  mat3 spin(vec3 a, float t){ float c=cos(t), s=sin(t), o=1.-c; return mat3(
    o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }
  void main(){
    float t = clamp((uT - iR.x*.4)/.6, 0., 1.); t = t*t*t*(t*(6.*t-15.)+10.);
    float arc = sin(3.14159*t), a = arc*(1.1+iR.y*1.8), c = cos(a), s = sin(a);
    vec3 p = mix(iA.xyz, iB.xyz, t);
    p.xz = mat2(c,-s,s,c)*p.xz;
    p *= 1. + arc*(.12+.6*iR.z);
    float size = mix(iA.w, iB.w, t)*(1.-.3*arc);
    if (gl_InstanceID >= uDrift) p.y += sin(uTime*.6+iR.x*6.28)*.12;
    p = uRot*p;
    vec2 d = p.xy-uPtr.xy; float f = exp(-dot(d,d)*2.6)*uPtr.z;
    p += vec3(d/(length(d)+.15)*.5, .75)*f*(.3+.7*iR.y);
    float r = length(p-vec3(uWave.xy,.6)), w = exp(-pow((r-uWave.z)*2.2,2.))*uWave.w;
    p += normalize(p-vec3(uWave.xy,.2)+1e-4)*w*(.5+.8*iR.z);
    mat3 q = uRot*spin(normalize(iR-.5+1e-4), arc*(2.+iR.y*5.)+(f+w)*(iR.z*2.4));
    vec3 world = p + q*(aPos*size);
    vN = q*aNor; vP = aPos; vF = abs(aNor); vL = uLight*vec4(world,1.);
    vC = mix(uPal[int(cA)], uPal[int(cB)], t);
    gl_Position = uDepth ? vL : uVP*vec4(world,1.);
  }`;
  const SHADOW = `
  uniform highp sampler2DShadow uShadow;
  float lit(vec4 l, float bias, float spread){
    vec3 p = l.xyz*.5+.5; if (p.x<0.||p.y<0.||p.x>1.||p.y>1.) return 1.;
    float s = 0.; for (int i=-2;i<=2;i++) for (int j=-2;j<=2;j++) s += texture(uShadow, vec3(p.xy+vec2(i,j)*spread, p.z-bias));
    return s/25.; }`;
  const FRAG = `#version 300 es
  precision highp float;
  in vec3 vN, vC, vP, vF; in vec4 vL; out vec4 o; uniform vec3 uSun; uniform bool uDepth;${SHADOW}
  void main(){
    if (uDepth) { o = vec4(1.); return; }
    vec3 n = normalize(vN); float nl = max(dot(n,uSun),0.);
    float sh = nl > 0. ? lit(vL, .004+.004*(1.-nl), .0011) : 0.;
    vec3 sky = mix(vec3(.17,.10,.62), vec3(.80,.78,1.), n.y*.5+.5);
    vec3 e = abs(vP)*2.*(1.-vF); float edge = smoothstep(.8,1.,max(e.x,max(e.y,e.z)));
    vec3 c = vC*(sky*.52 + vec3(1.,.97,.9)*nl*sh*.95)*(1.-.3*edge);
    o = vec4(pow(min(c,1.), vec3(1./2.2)), 1.);
  }`;
  const FLOOR_V = `#version 300 es
  layout(location=0) in vec3 aPos; uniform mat4 uVP, uLight; uniform float uY; out vec4 vL; out vec2 vQ;
  void main(){ vec3 w = vec3(aPos.x*18., uY, aPos.y*18.); vQ = w.xz; vL = uLight*vec4(w,1.); gl_Position = uVP*vec4(w,1.); }`;
  const FLOOR_F = `#version 300 es
  precision highp float; in vec4 vL; in vec2 vQ; out vec4 o;${SHADOW}
  void main(){ float a = (1.-lit(vL,.002,.0075))*.5*(1.-smoothstep(2.,6.,length(vQ))); o = vec4(vec3(.07,.03,.32)*a, a); }`;

  const program = (v, f) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  };
  let cubes, floor;
  try { cubes = program(VERT, FRAG); floor = program(FLOOR_V, FLOOR_F); } catch (err) { console.warn('Hero scene off:', err); fallback(); return; }

  // ---------- Geometry ----------
  const cube = [];
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const quad = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    if (s < 0) quad.reverse();
    for (const [u, v] of quad) {
      const p = [0, 0, 0], n = [0, 0, 0];
      p[axis] = s / 2; p[(axis + 1) % 3] = u / 2; p[(axis + 2) % 3] = v / 2; n[axis] = s;
      cube.push(...p, ...n);
    }
  }
  const cubeBuf = upload(new Float32Array(cube));
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const attr = (loc, buf, n, stride = 0, off = 0, div = 1) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off);
    gl.vertexAttribDivisor(loc, div);
  };
  attr(0, cubeBuf, 3, 24, 0, 0); attr(1, cubeBuf, 3, 24, 12, 0); attr(4, rand, 3);
  const bindShapes = (a, b) => {
    gl.bindVertexArray(vao);
    attr(2, buffers[a].pos, 4); attr(3, buffers[b].pos, 4); attr(5, buffers[a].col, 1); attr(6, buffers[b].col, 1);
  };
  const floorVao = gl.createVertexArray();
  gl.bindVertexArray(floorVao);
  attr(0, upload(new Float32Array([-0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0])), 3, 0, 0, 0);

  // ---------- Shadow map ----------
  const MAP = 1024, depth = gl.createTexture(), fbo = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, depth);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, MAP, MAP);
  for (const [k, v] of [['MIN_FILTER', gl.LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE], ['COMPARE_MODE', gl.COMPARE_REF_TO_TEXTURE], ['COMPARE_FUNC', gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  gl.drawBuffers([gl.NONE]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // ---------- Camera and light (column-major matrices) ----------
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const DIST = 9.6, TILT = 0.16, F = 1 / tan(0.3), FLOOR_Y = -2.35;
  const view = [1, 0, 0, 0, 0, cos(TILT), sin(TILT), 0, 0, -sin(TILT), cos(TILT), 0, 0, 0, -DIST, 1];
  const norm = (v) => { const l = hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sun = norm([-0.55, 1, 0.75]), right = norm(cross([0, 1, 0], sun)), up = cross(sun, right);
  const R = 3.7, Z = 6;
  const light = new Float32Array([right[0] / R, up[0] / R, -sun[0] / Z, 0, right[1] / R, up[1] / R, -sun[1] / Z, 0, right[2] / R, up[2] / R, -sun[2] / Z, 0, 0, 0, 0, 1]);
  const lin = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  const palette = new Float32Array(['#f4f1ff', '#2b1a8f', '#c6f432', '#b3a5ff'].flatMap(lin));

  // ---------- State ----------
  let W = 1, H = 1, aspect = 1, shift = 0, lift = 0, quality = 1, vp;
  let from = 0, to = 0, morph = 1, time = 0, last = 0, raf = 0, nextAuto = 7, visible = true;
  const ptr = { x: 0, y: 0, on: 0, goal: 0, tx: 0, ty: 0, nx: 0, ny: 0 };
  const wave = { x: 0, y: 0, r: 0, power: 0 };
  const yaw = { v: SHAPES[NAMES[0]].yaw, p: SHAPES[NAMES[0]].pitch };

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = min(window.devicePixelRatio || 1, small.matches ? 1.75 : 2) * quality;
    W = canvas.width = Math.round(r.width * dpr); H = canvas.height = Math.round(r.height * dpr);
    aspect = W / H;
    shift = small.matches ? 0 : 0.46;
    lift = small.matches ? -0.07 : 0.15; // between the menu bar and the buttons
    // Keep about 5.6 units of width free for the sculpture on its side of the hero
    const room = (small.matches ? 2 : 1.08) * aspect, cap = small.matches ? 1 : min(0.88, r.height / 1000), zoom = min(cap, room / 1.72);
    const f = F * zoom, n = 1, far = 40;
    const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, -shift, -lift, (far + n) / (n - far), -1, 0, 0, (2 * far * n) / (n - far), 0];
    vp = mul(proj, view);
    ptr.f = f;
  }

  // Pointer position on the sculpture's middle plane (z = 0)
  function toWorld(nx, ny) {
    const x = ((nx - shift) * aspect) / ptr.f, y = (ny - lift) / ptr.f;
    const dy = y * cos(TILT) - sin(TILT), dz = -y * sin(TILT) - cos(TILT);
    const cy = DIST * sin(TILT), cz = DIST * cos(TILT), t = -cz / dz;
    return [x * t, cy + dy * t];
  }

  function rotation() {
    const sway = still.matches ? 0 : sin(time * 0.45) * 0.3;
    const a = yaw.v + sway + ptr.tx * 0.35, b = yaw.p - ptr.ty * 0.18;
    const ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
    return new Float32Array([ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca]);
  }

  function draw() {
    const rot = rotation(), u = cubes.u, count = COUNT;
    gl.useProgram(cubes.p);
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uLight, false, light); gl.uniformMatrix3fv(u.uRot, false, rot);
    gl.uniform1f(u.uT, morph); gl.uniform1f(u.uTime, time); gl.uniform3f(u.uPtr, ptr.x, ptr.y, ptr.on);
    gl.uniform4f(u.uWave, wave.x, wave.y, wave.r, wave.power); gl.uniform3fv(u.uPal, palette); gl.uniform3fv(u.uSun, sun); gl.uniform1i(u.uShadow, 0); gl.uniform1i(u.uDrift, COUNT - 90);
    gl.bindVertexArray(vao);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);

    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, MAP, MAP); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(u.uDepth, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, depth);
    gl.uniform1i(u.uDepth, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);

    gl.useProgram(floor.p); gl.bindVertexArray(floorVao);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(floor.u.uVP, false, vp); gl.uniformMatrix4fv(floor.u.uLight, false, light); gl.uniform1f(floor.u.uY, FLOOR_Y); gl.uniform1i(floor.u.uShadow, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // ---------- Shape buttons and HUD ----------
  const buttons = Array.from(document.querySelectorAll('[data-shape]'));
  const hudFps = document.getElementById('hud-fps'), hudCubes = document.getElementById('hud-cubes');
  if (hudCubes) hudCubes.textContent = COUNT.toLocaleString('en-US');
  function show(i) {
    if (i === to) return;
    if (morph < 1) from = morph > 0.5 ? to : from;
    else from = to;
    to = i; morph = still.matches ? 1 : 0;
    bindShapes(from, to);
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shape === NAMES[to])));
    if (still.matches) { yaw.v = SHAPES[NAMES[to]].yaw; yaw.p = SHAPES[NAMES[to]].pitch; draw(); }
  }
  buttons.forEach((b) => b.addEventListener('click', () => { nextAuto = time + 18; show(NAMES.indexOf(b.dataset.shape)); wake(); }));

  // ---------- Loop ----------
  let frames = 0, clock = 0, slow = 0;
  function tick(now) {
    raf = 0;
    const dt = min((now - last) / 1000, 0.05), real = (now - last) / 1000;
    last = now; time += dt;
    if (morph < 1) morph = min(1, morph + dt / 2.1);
    const k = 1 - Math.exp(-dt * 5), goal = SHAPES[NAMES[to]];
    yaw.v += (goal.yaw - yaw.v) * k * 0.5; yaw.p += (goal.pitch - yaw.p) * k * 0.5;
    ptr.on += (ptr.goal - ptr.on) * k; ptr.tx += (ptr.nx - ptr.tx) * k; ptr.ty += (ptr.ny - ptr.ty) * k;
    if (wave.power > 0.002) { wave.r += dt * 5; wave.power *= Math.exp(-dt * 2.4); } else wave.power = 0;
    if (time > nextAuto) { nextAuto = time + 7; show((to + 1) % NAMES.length); }
    draw();

    // A browser that throttles this tab says nothing about the device: skip those frames
    if (real > 0.25) { frames = 0; clock = 0; } else { frames++; clock += real; }
    if (clock > 0.5) {
      const fps = frames / clock;
      if (hudFps) hudFps.textContent = String(Math.round(fps));
      slow = fps < 40 ? slow + 1 : 0;
      if (slow > 3 && quality > 0.5) { quality *= 0.75; slow = 0; resize(); }
      frames = 0; clock = 0;
    }
    wake();
  }
  const running = () => visible && !document.hidden && !still.matches && !document.documentElement.classList.contains('is-paused');
  function wake() {
    if (raf || !running()) return;
    if (performance.now() - last > 200) { last = performance.now(); frames = 0; clock = 0; }
    raf = requestAnimationFrame(tick);
  }

  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((e.clientY - r.top) / r.height) * 2;
    ptr.nx = nx; ptr.ny = ny; ptr.goal = 1;
    [ptr.x, ptr.y] = toWorld(nx, ny);
  });
  hero.addEventListener('pointerleave', () => { ptr.goal = 0; ptr.nx = ptr.ny = 0; });
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    [wave.x, wave.y] = toWorld(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    wave.r = 0; wave.power = 1;
  });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; visible = false; fallback(); });

  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('motionchange', wake);
  still.addEventListener('change', () => { draw(); wake(); });
  new ResizeObserver(() => { resize(); if (!running()) draw(); }).observe(canvas);

  resize();
  bindShapes(0, 0);
  // Opening move: start as the bolt and re-form into the headset
  if (!still.matches) { from = 3; morph = 0; bindShapes(3, 0); }
  draw();
  wake();
})();
