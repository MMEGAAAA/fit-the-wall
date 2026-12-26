// Pose shapes. Everything is in "stage units": the camera picture is 1 unit high, y goes down.
// Angles: 0 = straight down, 90 = straight out to the side, 180 = straight up. Negative = across the body.
// arms/legs: [upper, lower] per side. L is the left side of the mirrored screen (the player's own left).

const P = (name, tier, L, R, o = {}) => ({ name, tier, armL: L, armR: R, legL: o.legL || o.legs || [6, 4], legR: o.legR || o.legs || [6, 4],
  lean: o.lean || 0, legLen: o.legLen || 1, close: o.close !== false });

export const POSES = [
  P('Big T', 1, [90, 90], [90, 90]),
  P('Star', 1, [122, 122], [122, 122], { legs: [22, 22] }),
  P('Hands up', 1, [160, 168], [160, 168]),
  P('Cactus', 1, [90, 178], [90, 178]),
  P('Scarecrow', 1, [90, 4], [90, 4]),
  P('Superhero', 1, [58, -40], [58, -40], { legs: [18, 18] }),
  P('Penguin', 1, [54, 62], [54, 62]),
  P('Traffic cop', 2, [90, 178], [90, 4]),
  P('Disco', 2, [140, 140], [42, 42], { legs: [16, 16] }),
  P('Teapot', 2, [58, -40], [90, 150]),
  P('One wing', 2, [90, 90], [165, 172]),
  P('Goalkeeper', 2, [125, 125], [125, 125], { legs: [34, 6], legLen: .82, close: false }),
  P('Flamingo', 2, [90, 90], [90, 90], { legL: [48, -42], close: false }),
  P('Lunge', 2, [90, 90], [90, 90], { legL: [48, 2], legR: [30, 30], close: false }),
  P('Ballerina', 3, [138, 204], [138, 204], { legL: [48, -42] }),
  P('Muscles', 3, [92, 200], [92, 200], { legs: [18, 18] }),
  P('Windmill', 3, [118, 118], [62, 62], { lean: 22, legs: [22, 22] }),
  P('Surfer', 3, [105, 105], [75, 75], { lean: -10, legs: [38, 2], legLen: .8, close: false }),
  P('Frog', 3, [90, 178], [90, 178], { legs: [48, -6], legLen: .66, close: false }),
  P('Side kick', 4, [120, 120], [58, -40], { legR: [58, 58], close: false }),
  P('Tightrope', 4, [112, 112], [68, 68], { lean: 16, legR: [48, -42], close: false }),
  P('Statue', 4, [165, 172], [58, -40], { legR: [48, -42], close: false }),
  P('Sumo', 4, [90, 4], [90, 4], { legs: [56, 0], legLen: .72, close: false }),
];

export const READY = P('Ready', 0, [160, 172], [160, 172]);
export const STAND = P('Stand', 0, [14, 8], [14, 8]);

export const flip = p => ({ ...p, armL: p.armR, armR: p.armL, legL: p.legR, legR: p.legL, lean: -p.lean });

// Average human proportions as a share of body height; a player's own measurements replace these.
export const RATIO = { T: .29, sw: .108, hw: .062, ua: .165, fa: .145, th: .235, sn: .235, head: .135 };
export const defaultBody = H => { const b = { H }; for (const k in RATIO) b[k] = RATIO[k] * H; return b; };

const rad = a => a * Math.PI / 180;
export function buildJoints(p, b, anchor) {
  const J = {}, le = rad(p.lean), up = [Math.sin(le), -Math.cos(le)], ac = [Math.cos(le), Math.sin(le)];
  const go = (o, a, s, l) => ({ x: o.x + s * Math.sin(rad(a)) * l, y: o.y + Math.cos(rad(a)) * l });
  const sm = { x: up[0] * b.T, y: up[1] * b.T };
  J.head = { x: sm.x + up[0] * b.head, y: sm.y + up[1] * b.head };
  for (const [k, s] of [['L', -1], ['R', 1]]) {
    J['hip' + k] = { x: s * b.hw, y: 0 };
    J['sh' + k] = { x: sm.x + s * ac[0] * b.sw, y: sm.y + s * ac[1] * b.sw };
    const [a1, a2] = p['arm' + k], [l1, l2] = p['leg' + k];
    J['el' + k] = go(J['sh' + k], a1, s, b.ua);
    J['wr' + k] = go(J['el' + k], a2, s, b.fa);
    J['ha' + k] = go(J['wr' + k], a2, s, b.fa * .45);
    J['kn' + k] = go(J['hip' + k], l1, s, b.th * p.legLen);
    J['an' + k] = go(J['kn' + k], l2, s, b.sn * (p.legLen < 1 ? (1 + p.legLen) / 2 : 1));
    J['ft' + k] = { x: J['an' + k].x + s * .02 * b.H, y: J['an' + k].y + .018 * b.H };
  }
  let dx = anchor.x, dy;
  if (anchor.close) { dx -= sm.x * .5; dy = anchor.shoulderY - sm.y; }
  else dy = anchor.floor - Math.max(J.anL.y, J.anR.y);
  for (const k in J) { J[k].x += dx; J[k].y += dy; }
  return J;
}

// Signed distance to a body shape: negative inside. m = extra room around the body.
export function bodySDF(J, H, m, close) {
  const c = [], add = (a, b, r1, r2) => c.push([a.x, a.y, b.x - a.x, b.y - a.y, r1 * H + m, (r2 - r1) * H, 1 / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1e-9)]);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const sm = mid(J.shL, J.shR), hm = mid(J.hipL, J.hipR);
  add(J.head, { x: J.head.x, y: J.head.y - .02 * H }, .066, .066);
  add(J.head, sm, .042, .05);
  add(J.shL, J.shR, .042, .042); add(sm, hm, .075, .07);
  for (const k of ['L', 'R']) {
    add(J['sh' + k], J['hip' + k], .045, .058);
    add(J['sh' + k], J['el' + k], .038, .032); add(J['el' + k], J['wr' + k], .032, .026); add(J['wr' + k], J['ha' + k], .028, .03);
    if (close) { const h = J['hip' + k]; add(h, { x: h.x, y: h.y + H }, .07, .07); }
    else { add(J['hip' + k], J['kn' + k], .06, .045); add(J['kn' + k], J['an' + k], .044, .032); add(J['an' + k], J['ft' + k], .034, .034); }
  }
  const K = .022 * H;
  return (x, y) => {
    let d = 1e3;
    for (let i = 0; i < c.length; i++) {
      const q = c[i], px = x - q[0], py = y - q[1];
      let t = (px * q[2] + py * q[3]) * q[6]; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const e = Math.hypot(px - t * q[2], py - t * q[3]) - q[4] - t * q[5];
      const h = Math.max(K - Math.abs(d - e), 0) / K;
      d = Math.min(d, e) - h * h * K * .25;
    }
    return d;
  };
}

// Marching squares: turns distance functions into closed outlines.
const SEG = { 1: ['L', 'T'], 2: ['T', 'R'], 4: ['R', 'B'], 8: ['B', 'L'], 3: ['L', 'R'], 6: ['T', 'B'], 12: ['R', 'L'], 9: ['B', 'T'], 7: ['L', 'B'], 14: ['T', 'L'], 13: ['R', 'T'], 11: ['B', 'R'], 5: ['L', 'T', 'R', 'B'], 10: ['T', 'R', 'B', 'L'] };
export function outlines(sdfs, x0, y0, x1, y1, step = .0085) {
  const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1, v = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let d = 1; // the border stays "solid" so every outline closes
    if (i && j && i < nx - 1 && j < ny - 1) for (const f of sdfs) d = Math.min(d, f(x0 + i * step, y0 + j * step));
    v[j * nx + i] = d;
  }
  const next = new Map(), pt = new Map();
  const edge = (i, j, e) => {
    let a, b, key;
    if (e === 'T') { a = [i, j]; b = [i + 1, j]; key = 2 * (j * nx + i); }
    else if (e === 'B') { a = [i, j + 1]; b = [i + 1, j + 1]; key = 2 * ((j + 1) * nx + i); }
    else if (e === 'L') { a = [i, j]; b = [i, j + 1]; key = 2 * (j * nx + i) + 1; }
    else { a = [i + 1, j]; b = [i + 1, j + 1]; key = 2 * (j * nx + i + 1) + 1; }
    if (!pt.has(key)) {
      const va = v[a[1] * nx + a[0]], vb = v[b[1] * nx + b[0]], t = Math.min(.98, Math.max(.02, va / (va - vb)));
      pt.set(key, [x0 + (a[0] + (b[0] - a[0]) * t) * step, y0 + (a[1] + (b[1] - a[1]) * t) * step]);
    }
    return key;
  };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = j * nx + i, s = SEG[(v[o] < 0) | (v[o + 1] < 0) << 1 | (v[o + nx + 1] < 0) << 2 | (v[o + nx] < 0) << 3];
    if (s) for (let k = 0; k < s.length; k += 2) next.set(edge(i, j, s[k]), edge(i, j, s[k + 1]));
  }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value, l = []; let k = start;
    while (next.has(k)) { l.push(pt.get(k)); const n = next.get(k); next.delete(k); k = n; }
    if (l.length < 12) continue;
    let s = l; for (let r = 0; r < 2; r++) s = s.map((p, i) => { const a = s[(i || s.length) - 1], b = s[(i + 1) % s.length]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
    loops.push(s.filter((_, i) => i % 2 === 0));
  }
  const inside = (p, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
  // depth 0 = opening, depth 1 = island of wall inside an opening (for example inside a bent elbow)
  return loops.map(l => ({ pts: l, island: loops.filter(o => o !== l && inside(l[0], o)).length % 2 === 1 }));
}

export const svgPath = loops => loops.map(l => 'M' + l.pts.map(p => p[0].toFixed(3) + ' ' + p[1].toFixed(3)).join('L') + 'Z').join('');

const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
// How well a player's joints fit a target. Two things count: nothing sticks out, and hands/feet reach their ends.
export function judge(J, t) {
  const H = t.body.H, close = t.anchor.close, parts = {}, tol = t.tol;
  const reach = (k, T) => { const a = J[k], b = t.joints[k]; parts[k] = clamp(1 - (Math.hypot(a.x - b.x, a.y - b.y) / H - T) / (T * 1.15)); };
  reach('wrL', tol); reach('wrR', tol); reach('head', tol); reach('elL', tol * .6); reach('elR', tol * .6);
  if (!close) for (const k of ['anL', 'anR', 'knL', 'knR']) if (J[k].v > .35) reach(k, tol * (k[0] === 'a' ? .9 : .75));
  let n = 0, ok = 0; const out = [];
  const test = (a, b, f, r) => {
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, good = t.sdf(x, y) < -r * H * .55;
    n++; if (good) ok++; else out.push({ x, y });
  };
  test(J.head, J.head, 0, .05);
  for (const k of ['L', 'R']) {
    test(J['sh' + k], J['el' + k], .5, .034); test(J['el' + k], J['wr' + k], 0, .03); test(J['el' + k], J['wr' + k], .5, .028); test(J['el' + k], J['wr' + k], 1, .025);
    test(J['sh' + k], J['hip' + k], .5, .04);
    if (!close && J['kn' + k].v > .35) { test(J['hip' + k], J['kn' + k], .6, .045); test(J['kn' + k], J['an' + k], 0, .04); if (J['an' + k].v > .35) { test(J['kn' + k], J['an' + k], .5, .035); test(J['kn' + k], J['an' + k], 1, .03); } }
  }
  const r = Object.values(parts), min = Math.min(...r), avg = r.reduce((a, b) => a + b, 0) / r.length;
  const fit = .45 * ok / n + .55 * (.5 * min + .5 * avg);
  return { fit, pass: fit >= .7 && min > .22 && ok / n > .72, parts, out };
}
