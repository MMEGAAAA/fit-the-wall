import * as THREE from 'three';
import { POSES, STAND, flip, RATIO, defaultBody, buildJoints, bodySDF, outlines, svgPath, judge } from './poses.js';
import { Tracker, SimTracker, PHONE } from './tracker.js';
import { wake, toggleMute, isMuted, sfx, beat, tempo, speak } from './sound.js';

const $ = id => document.getElementById(id), q = new URLSearchParams(location.search), SIM = q.has('sim');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, pick = a => a[Math.random() * a.length | 0];
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const PCOL = ['#ff7a2f', '#39c6ff'], WALLS = [['#ffc928', '#f5b514'], ['#ff6b57', '#f0523e'], ['#5fd3a4', '#46bf8e'], ['#5aa9ff', '#4193ee'], ['#ff9ac2', '#f380ae'], ['#f4f0e4', '#e4dcc6']];
const ROUNDS = 12, D = 1.6, FAR = -9;

/* ---------- 3D stage: 1 unit = camera picture height, player stands at z = 0 ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene(); scene.background = new THREE.Color('#06343d');
const camera = new THREE.PerspectiveCamera(50, 1, .03, 60); camera.position.z = D;
const sky = new THREE.HemisphereLight('#ffffff', '#93a4ab', 2.1); scene.add(sky); const sun = new THREE.DirectionalLight('#fff4dc', 1.6); sun.position.set(-1.2, 2, 3); scene.add(sun);
const vs = 'varying vec2 u;void main(){u=vec2(1.-uv.x,uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const room = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, dim: { value: 0 } }, vertexShader: vs,
  fragmentShader: 'uniform sampler2D t;uniform float dim;varying vec2 u;void main(){gl_FragColor=vec4(texture2D(t,u).rgb*(1.-dim),1.);}' }));
room.renderOrder = -10; room.visible = false;
const edge = new THREE.Mesh(room.geometry, room.material.clone()); edge.material.uniforms.dim.value = .55;
edge.material.fragmentShader = 'uniform sampler2D t;uniform float dim;varying vec2 u;void main(){vec3 c=vec3(0.);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)c+=texture2D(t,u+vec2(float(i),float(j))*.009).rgb;gl_FragColor=vec4(c/25.*(1.-dim),1.);}'; edge.renderOrder = -11; edge.visible = false; scene.add(edge); // fills the window edges with the same room
const cut = new THREE.Mesh(room.geometry, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: null }, m: { value: null }, a: { value: 0 }, px: { value: new THREE.Vector2() } }, vertexShader: vs,
  fragmentShader: `uniform sampler2D t,m;uniform float a;uniform vec2 px;varying vec2 u;
    void main(){vec3 c=texture2D(t,u).rgb;vec2 q=px*3.;float e=texture2D(m,u+q).r,f=texture2D(m,u-q).r,g=texture2D(m,u+q*vec2(1,-1)).r,h=texture2D(m,u-q*vec2(1,-1)).r,k=texture2D(m,u).r;
      float lo=min(k,min(min(e,f),min(g,h))),hi=max(k,max(max(e,f),max(g,h)));
      if(hi>.08&&lo<.92){float w=.25;k*=w;for(int i=1;i<=12;i++){float r=float(i),n=r*2.399;vec2 p=u+vec2(cos(n),sin(n))*sqrt(r)*px;vec3 d=texture2D(t,p).rgb-c;float z=exp(-dot(d,d)*45.-r*.07);k+=texture2D(m,p).r*z;w+=z;}k/=w;} // near an edge, listen to pixels of the same colour
      gl_FragColor=vec4(c,smoothstep(.36,.64,k)*a);}` }));
cut.renderOrder = 5; cut.visible = false; scene.add(room, cut);

function paint(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
// Padded wall patterns: stripes, bricks, dots, tiles. Each has a colour picture and a height picture.
const PATTERNS = [
  (g, z) => { for (let x = -512; x <= 512; x += 256) { g.beginPath(); g.moveTo(x, z); g.lineTo(x + z, 0); g.lineTo(x + z + 128, 0); g.lineTo(x + 128, z); g.fill(); } },
  (g, z) => { for (let r = 0; r < 4; r++) for (let c = -1; c < 3; c++) { g.beginPath(); g.roundRect(c * 256 + (r % 2) * 128 + 7, r * 128 + 7, 242, 114, 20); g.fill(); } },
  (g, z) => { for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if ((r + c) % 2 === 0) { g.beginPath(); g.arc(c * 128, r * 128, 40, 0, 7); g.fill(); } },
  (g, z) => { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.beginPath(); g.roundRect(c * 128 + 6, r * 128 + 6, 116, 116, 26); g.fill(); } }];
const wallTex = WALLS.map(([a, b], i) => paint(512, 512, g => { g.fillStyle = i % 4 % 2 ? b : a; g.fillRect(0, 0, 512, 512); g.fillStyle = i % 4 % 2 ? a : b; PATTERNS[i % 4](g, 512); for (let k = 0; k < 900; k++) { g.fillStyle = Math.random() < .5 ? '#ffffff14' : '#0000000c'; g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 0, 7); g.fill(); } }));
const wallBump = PATTERNS.map(f => { const t = paint(512, 512, g => { g.fillStyle = '#555'; g.fillRect(0, 0, 512, 512); g.filter = 'blur(5px)'; g.fillStyle = '#fff'; for (const x of [-512, 0, 512]) for (const y of [-512, 0, 512]) { g.save(); g.translate(x, y); f(g, 512); g.restore(); } }); t.colorSpace = THREE.NoColorSpace; return t; });
[...wallTex, ...wallBump].forEach(t => t.repeat.set(2, 2));
const wallMat = WALLS.map(([a, b], i) => [new THREE.MeshStandardMaterial({ map: wallTex[i], bumpMap: wallBump[i % 4], bumpScale: 2, roughness: .62 }), new THREE.MeshStandardMaterial({ color: new THREE.Color(b).lerp(new THREE.Color('#fff'), .45), roughness: .5 })]);

const bitGeo = new THREE.BoxGeometry(.045, .045, .045), bits = [];
function burst(x, y, col, n, spread = 1) { if (bits.length > 90) return; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(bitGeo, new THREE.MeshLambertMaterial({ color: col || pick(WALLS)[0] })); m.position.set(x + (Math.random() - .5) * .5 * spread, y + (Math.random() - .5) * .7 * spread, .05); m.scale.setScalar(.35 + Math.random()); m.v = new THREE.Vector3((Math.random() - .5) * 1.8, Math.random() * 1.6, Math.random() * 1.1); m.w = Math.random() * 9; m.life = 1.4; scene.add(m); bits.push(m); } }

/* ---------- layout ---------- */
const ink = $('ink').getContext('2d'); let view = { s: 1, ox: 0, oy: 0 };
function layout() {
  const w = innerWidth, h = innerHeight, A = tr.aspect, s = Math.min(h, w / A), r = Math.min(devicePixelRatio, 2) * sharp;
  view = { s, ox: (w - s * A) / 2, oy: (h - s) / 2 }; renderer.setPixelRatio(r); renderer.setSize(w, h, false);
  $('ink').width = w * r; $('ink').height = h * r; view.r = r;
  camera.aspect = w / h; camera.fov = 2 * Math.atan(h / s / 2 / D) * 180 / Math.PI; camera.updateProjectionMatrix();
  room.scale.set(A, 1, 1); const cv = Math.max(w / (s * A), h / s); edge.scale.set(A * cv, cv, 1); cut.scale.set(A, 1, 1); drawArt();
}
let sharp = 1, slow = 16, slowAt = 0; // picture sharpness goes down by itself when a device is too slow
const px = x => view.ox + x * view.s;

/* ---------- state ---------- */
const tr = SIM ? new SimTracker() : new Tracker();
let state = 'menu', n = 1, players = [], close = false, wall = null, idx = 0, clock = 0, timer = 0, shake = 0, lostFor = 0, paused = false, lastPose = null, photos = [], colour = 0, ready;
const load = () => ready ||= tr.load().catch(e => { ready = null; throw e; });
load().catch(() => {}); // fetch the tracking model while the menu is showing

function show(id) { for (const k of ['menu', 'setup', 'over']) $(k).hidden = k !== id; document.body.dataset.state = state; $('hud').hidden = $('bar').hidden = $('pause').hidden = state !== 'play'; }
function say(t, small) { $('big').textContent = t; $('big').className = small ? 'msg' : ''; }
function status(t, err) { $('status').textContent = t; $('status').className = err ? 'err' : ''; }

const HINT = PHONE ? 'Lean your phone upright, then step back 2 to 3 metres. Turn the sound up, the game talks to you.' : 'Stand 2 to 3 metres back, with light on your front.';
let lock; async function keepAwake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} } // stop the phone from going to sleep

async function begin(count) {
  wake(); keepAwake(); if (PHONE && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  $('one').disabled = $('two').disabled = true;
  try {
    status('Allow the camera when your phone or browser asks.');
    if (!SIM && !q.get('video') && !navigator.mediaDevices?.getUserMedia) throw { name: 'NoAPI' };
    await tr.start(localStorage.wallCam);
    status('Loading body tracking. The first time takes a little longer.');
    await load(); useFrame(); layout(); listCameras(); room.visible = edge.visible = cut.visible = true;
    toSetup(count); status(HINT);
  } catch (e) {
    console.error(e); tr.stop();
    status({ NotAllowedError: 'The camera is blocked. ' + (PHONE ? 'Allow it for this page in your browser settings, then load the page again.' : 'Click the camera icon in the address bar, choose Allow, then try again.'), NotFoundError: 'No camera found. Connect one and try again.', NotReadableError: 'Another app is using the camera. Close it (Zoom, FaceTime, Photo Booth) and try again.', NoAPI: PHONE ? 'The camera only works on a link that starts with https.' : 'Open the game with "Play Fit the Wall.command". The camera does not work from a plain file.' }[e.name] || 'Body tracking could not load. Check your internet and try again.', true);
  }
  $('one').disabled = $('two').disabled = false;
}
let maskTex, frameTex;
function useFrame() {
  frameTex?.dispose(); maskTex?.dispose();
  frameTex = new THREE.CanvasTexture(tr.frame); frameTex.colorSpace = THREE.NoColorSpace; frameTex.generateMipmaps = false; frameTex.minFilter = THREE.LinearFilter;
  maskTex = new THREE.DataTexture(tr.mask, tr.mw, tr.mh, THREE.RedFormat); maskTex.flipY = true; maskTex.unpackAlignment = 1; maskTex.minFilter = maskTex.magFilter = THREE.LinearFilter; maskTex.needsUpdate = true;
  room.material.uniforms.t.value = edge.material.uniforms.t.value = cut.material.uniforms.t.value = frameTex; cut.material.uniforms.m.value = maskTex; cut.material.uniforms.px.value.set(1.2 / tr.mw, 1.2 / tr.mh);
}
async function listCameras() {
  const c = await tr.cameras(); $('cam').hidden = c.length < 2; $('cam').replaceChildren(...c.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId, false, d.deviceId === tr.deviceId)));
}

/* ---------- setup: check that the camera sees everyone well ---------- */
function toSetup(count = n) {
  n = count; state = 'setup'; close = false; paused = false; $('pause').textContent = 'Pause'; tr.setPlayers(n); clearWall(); endBonus(); tipSaid = ''; say(''); beat(false);
  players = Array.from({ length: n }, (_, i) => ({ i, score: 0, lives: 3, combo: 0, hold: 0, ok: false, rec: [], samples: [], buf: [], name: n === 1 ? 'You' : `Player ${i + 1}` }));
  $('cards').className = n === 2 ? 'two' : ''; $('cards').replaceChildren(...players.map(p => { const d = document.createElement('div'); d.className = 'card c' + p.i; d.innerHTML = `<b>${p.name}</b><span>Head</span><span>Hands</span><span>Feet</span><span>Distance</span>`; return d; }));
  show('setup');
}
const seen = (i, now, ms = 350) => tr.slots[i]?.J && now - tr.slots[i].seen < ms ? tr.slots[i].J : null;
const handsUp = J => J && J.wrL.y < J.head.y - .02 && J.wrR.y < J.head.y - .02 && Math.min(J.wrL.y, J.wrR.y) > -.02;
function measure(J) {
  const sm = mid(J.shL, J.shR), hm = mid(J.hipL, J.hipR), T = dist(sm, hm), sw = dist(J.shL, J.shR) / 2;
  return { T, sw, hw: dist(J.hipL, J.hipR) / 2, ua: (dist(J.shL, J.elL) + dist(J.shR, J.elR)) / 2, fa: (dist(J.elL, J.wrL) + dist(J.elR, J.wrR)) / 2, th: (dist(J.hipL, J.knL) + dist(J.hipR, J.knR)) / 2, sn: (dist(J.knL, J.anL) + dist(J.knR, J.anR)) / 2,
    head: dist(sm, J.head), x: hm.x, sx: sm.x, sy: sm.y, floor: Math.max(J.anL.y, J.anR.y), up: handsUp(J), feet: Math.min(J.anL.v, J.anR.v) > .5 && Math.max(J.anL.y, J.anR.y) < .985 };
}
function check(p, now, dt) {
  const J = seen(p.i, now), A = tr.aspect, card = $('cards').children[p.i].querySelectorAll('span');
  if (!J) { p.hold = 0; p.ok = false; card.forEach(c => c.className = ''); return 'Step into view'; }
  const m = measure(J), H = m.feet ? (m.floor - J.head.y) / .885 : m.sw / RATIO.sw, up = m.up;
  const head = J.head.y > .05, hands = J.wrL.v > .5 && J.wrR.v > .5 && [J.wrL, J.wrR].every(w => w.x > 0 && w.x < A && w.y < 1), edge = Math.min(.42 * H, A * .2), centre = m.sx > edge && m.sx < A - edge;
  const other = n === 2 && seen(1 - p.i, now), apart = !other || Math.abs(mid(other.shL, other.shR).x - m.sx) > Math.min(.62 * H, .5), size = H > (m.feet ? (A < 1 ? .32 : .4) : .3) && H < (n === 2 && m.feet ? 1.02 : 1.6);
  [head, hands || up, m.feet, size && centre && apart].forEach((v, i) => card[i].className = v ? 'ok' : '');
  let msg = !head ? 'Step back or tilt the camera up' : !size && H < .5 && m.feet ? 'Come a little closer' : !apart ? 'Move further apart' : !centre ? (m.sx < A / 2 ? 'Move right' : 'Move left') + ' a little' : !m.feet ? 'Step back until I see your feet' : 'Raise both hands to start';
  const good = head && centre && apart && size;
  if (up && good) { p.hold += dt; if (p.hold > .15) p.rec.push(m); } else { p.hold = Math.max(0, p.hold - dt * 2); if (good) { p.samples.push(m); if (p.samples.length > 60) p.samples.shift(); } if (!p.hold && !p.ok) p.rec = []; } // keep the measurements while waiting for the other player
  const need = m.feet ? 1.1 : 3; p.prog = clamp(p.hold / need, 0, 1); p.tight = .97 * H + .06 > A / n + .04;
  if (p.hold >= need && !p.ok) { p.ok = true; p.okAt = now; p.close = !m.feet; sfx.ready(); }
  if (p.ok && now - p.okAt > 15000) { p.ok = false; p.hold = 0; p.rec = []; }
  return p.ok ? (n === 2 ? 'Ready, wait' : 'Ready') : up && good ? 'Hold it' : msg;
}
function calibrate(p) {
  const all = p.rec.length ? p.rec : p.samples, rel = p.samples.length > 8 ? p.samples : all, M = (s, k) => median(s.map(o => o[k]));
  const H = close ? M(rel, 'sw') / RATIO.sw : (M(all, 'floor') - 0) && median(rel.map(o => o.T / RATIO.T).concat(all.map(o => (o.T + o.th + o.sn) / (RATIO.T + RATIO.th + RATIO.sn))));
  const b = defaultBody(H), fit = (k, s) => clamp(M(s, k), b[k] * .82, b[k] * 1.2);
  b.sw = fit('sw', rel); b.ua = fit('ua', all); b.fa = fit('fa', all);
  if (!close) { b.T = fit('T', rel); b.hw = fit('hw', rel); b.th = fit('th', all); b.sn = fit('sn', all); b.head = fit('head', rel); }
  p.base = b; p.ref = M(all, close ? 'sw' : 'T'); p.body = b; p.live = [];
  const e = Math.min(.5 * H, tr.aspect / 2 / n);
  p.anchor = { close, x: clamp(M(all, close ? 'sx' : 'x'), e, tr.aspect - e), floor: M(all, 'floor'), shoulderY: M(rel, 'sy') };
}
// If someone drifts nearer or further during the game, the holes grow or shrink with them.
function adapt(p) {
  if (p.live.length < 12) return; const r = clamp(median(p.live.map(o => o.k)) / p.ref, .7, 1.35), s = Math.abs(r - 1) < .04 ? 1 : r;
  p.body = {}; for (const k in p.base) p.body[k] = p.base[k] * s;
  p.anchor = { ...p.anchor, floor: clamp(median(p.live.map(o => o.floor)), .5, .99), shoulderY: median(p.live.map(o => o.sy)) }; p.live = [];
}

/* ---------- walls ---------- */
function startGame() {
  close = players.some(p => p.close); players.forEach(calibrate); tr.locked = true; idx = 0; photos = []; lastPose = null; state = 'count'; timer = 0; show(); say('3'); sfx.tick();
}
// Phones held upright show a narrow picture: only use shapes that fit in it.
function width(pose, p) { const xs = Object.values(buildJoints(pose, p.body, { ...p.anchor, x: 0 })).map(o => o.x); return Math.max(...xs) - Math.min(...xs) + .08; }
const fits = (pose, p) => width(pose, p) <= (n === 1 ? tr.aspect + .02 : tr.aspect / 2 + .12);
function choose(who) {
  const hard = n === 1 ? idx : idx * 1.35, max = hard < 4 ? 1 : hard < 9 ? 2 : hard < 15 ? 3 : 4, min = hard < 9 ? 1 : 2;
  const can = POSES.filter(p => p.name !== lastPose && (!close || p.close)), room = can.filter(p => who.every(o => fits(p, o))); let set = room.filter(p => p.tier <= max && p.tier >= min);
  if (set.length < 2) set = room.filter(p => p.tier <= max + 1); if (set.length < 2) set = can.sort((a, b) => width(a, who[0]) - width(b, who[0])).slice(0, 4); const p = pick(set); lastPose = p.name; return Math.random() < .5 ? flip(p) : p;
}
function spawn() {
  clearWall(); const hard = n === 1 ? idx : idx * 1.35, m0 = Math.max(.028, .049 - hard * .0013), A = tr.aspect; players.forEach(adapt); const same = n === 2 && Math.random() < .4, first = choose(same ? players : [players[0]]);
  const targets = players.map(p => {
    const pose = p.i === 0 || same ? (p.i && Math.random() < .5 ? flip(first) : first) : choose([p]), anchor = { ...p.anchor }; let move = 0;
    if (n === 1 && idx > 2 && Math.random() < .35) move = (Math.random() < .5 ? -1 : 1) * lerp(.22, .42, Math.random()) * p.body.H;
    let j = buildJoints(pose, p.body, { ...anchor, x: anchor.x + move });
    const xs = Object.values(j).map(o => o.x), lo = Math.min(...xs) - .06, hi = Math.max(...xs) + .06, fix = lo < 0 ? -lo : hi > A ? A - hi : 0; // keep the hole in the picture
    if (fix) { for (const k in j) j[k].x += fix; } if (Math.abs(move + fix) < .12) move = 0;
    const m = m0 * p.body.H / .8;
    return { pose, joints: j, body: p.body, anchor, move: move + fix, tol: Math.max(.075, .1 - hard * .0015), sdf: bodySDF(j, p.body.H, m, close), best: 0, now: null };
  });
  const loops = outlines(targets.map(t => t.sdf), -.12, -.12, A + .12, 1.12), v = p => new THREE.Vector2(p[0] - A / 2, .5 - p[1]);
  const W = Math.max(A / 2 + .75, innerWidth / view.s / 2 + .2), V = Math.max(.85, innerHeight / view.s / 2 + .15), shape = new THREE.Shape([[-W, V], [W, V], [W, -V], [-W, -V]].map(p => new THREE.Vector2(...p))), shapes = [shape];
  for (const l of loops) l.island ? shapes.push(new THREE.Shape(l.pts.map(v))) : shape.holes.push(new THREE.Path(l.pts.map(v)));
  const c = colour++ % WALLS.length, geo = new THREE.ExtrudeGeometry(shapes, { depth: .17, bevelEnabled: true, bevelThickness: .015, bevelSize: .011, bevelOffset: -.011, bevelSegments: 2, curveSegments: 1 }); geo.translate(0, 0, -.185);
  const mesh = new THREE.Mesh(geo, wallMat[c]);
  mesh.position.z = FAR; scene.add(mesh);
  const time = (n === 1 ? Math.max(1.7, 6 * .93 ** idx) : Math.max(2, 6 * .91 ** idx)) * (+q.get('slow') || 1);
  tempo(112 * Math.min(1.6, (6 / time) ** .4)); // music speeds up with the walls
  wall = { mesh, targets, t: 0, time, phase: 'come', path: new Path2D(svgPath(loops)), col: WALLS[c][0] };
  tr.targets = targets; players.forEach(p => { p.buf = []; p.was = false; });
  $('pose').textContent = n === 2 && !same ? 'Two shapes!' : first.name; const mv = n === 1 && targets[0].move; $('count').textContent = (n === 1 ? `Wall ${idx + 1}` : `Wall ${idx + 1} of ${ROUNDS}`) + (mv ? (mv < 0 ? '. Step left' : '. Step right') : ''); sfx.spawn();
  speak((n === 2 && !same ? 'Two shapes' : first.name) + (mv ? (mv < 0 ? ', step left' : ', step right') : ''));
}
function clearWall() { if (wall) { scene.remove(wall.mesh); wall.mesh.geometry.dispose(); wall = null; } tr.targets = null; }

function decide() {
  wall.phase = 'pass'; wall.t2 = 0; let all = true;
  players.forEach((p, i) => {
    const t = wall.targets[i], b = p.buf.reduce((a, o) => o.fit > (a?.fit ?? -1) ? o : a, null), ok = !!b && p.buf.some(o => o.pass), f = ok ? Math.max(b.fit, .7) : b?.fit || 0; let text;
    const g = f > .93 ? 3 : f > .82 ? 2 : 1;
    if (ok) { p.combo++; const pts = Math.round(f * 100) + Math.min(5, p.combo - 1) * 10; p.score += pts; text = ['', 'Made it!', 'Great!', 'Perfect!'][g] + `\n+${pts}`; sfx.pass(g); if (g > 1) burst(t.joints.head.x - tr.aspect / 2, .1, null, g === 3 ? 22 : 10, 1.8); if (g === 3) punch = 1; }
    else { all = false; p.combo = 0; if (n === 1) p.lives--; text = b ? 'Bonk!' : 'Where are you?'; burst(t.joints.head.x - tr.aspect / 2, 0, wall.col, 26); }
    p.passed = ok; p.fitAt = f; const e = $('pop' + i); e.textContent = text; e.style.left = px(t.joints.head.x) + 'px'; e.style.color = ok ? '#52e07c' : '#ff8a7e'; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on');
  });
  if (!all) { wall.phase = 'bonk'; shake = 1; sfx.bonk(); } wall.shot = 2; wall.all = all; hud();
}
function snap() { // instant photo of the moment of impact
  const c = document.createElement('canvas'), A = tr.aspect, r = renderer.getPixelRatio(); c.width = 480; c.height = Math.round(480 / A);
  c.getContext('2d').drawImage(renderer.domElement, view.ox * r, view.oy * r, view.s * A * r, view.s * r, 0, 0, c.width, c.height);
  photos.push({ src: c.toDataURL('image/jpeg', .82), ok: wall.all, fit: Math.max(...players.map(p => p.fitAt)), name: wall.targets[0].pose.name, k: idx });
}
function nextWall() { idx++; if (n === 1 ? players[0].lives <= 0 : idx >= ROUNDS) return gameOver(); if (n === 1 ? idx % 5 === 0 : idx === 4 || idx === 8) return startBonus(); spawn(); }

/* ---------- bonus round: grab coins with your hands ---------- */
const coinGeo = new THREE.CylinderGeometry(.042, .042, .012, 28).rotateX(Math.PI / 2), coinMat = new THREE.MeshStandardMaterial({ color: '#ffcb2e', roughness: .3, emissive: '#a86400', emissiveIntensity: .5 }), starShape = new THREE.Shape(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? .011 : .026, a = i * Math.PI / 5; return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r); }));
const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: .02, bevelEnabled: false }).translate(0, 0, -.01), starMat = new THREE.MeshStandardMaterial({ color: '#fff3c2', roughness: .4 });
let bonus = null; const NEED = 6;
function startBonus() {
  clearWall(); players.forEach(p => { adapt(p); p.coins = 0; }); bonus = { t: 0, time: Math.max(6, 9 - idx * .1), list: [], wait: 1.2 }; $('pose').textContent = 'Coin time!'; $('count').textContent = 'Grab them with your hands'; hud();
  say(n === 1 && players[0].lives < 3 ? `Grab ${NEED} coins for a heart!` : 'Grab the coins!', true); speak('Bonus! Grab the coins'); sfx.go();
}
function coin(p) {
  const m = new THREE.Group(), A = tr.aspect, b = p.body, R = b.ua + b.fa, mine = bonus.list.filter(c => c.p === p); m.add(new THREE.Mesh(coinGeo, coinMat), new THREE.Mesh(starGeo, starMat)); let x, y;
  for (let k = 0; k < 12; k++) { const a = (35 + Math.random() * 130) * Math.PI / 180, s = Math.random() < .5 ? -1 : 1, r = R * lerp(.7, 1.15, Math.random()); x = clamp(p.anchor.x + s * (b.sw + Math.sin(a) * r), .07, A - .07); y = clamp(p.anchor.shoulderY2 + Math.cos(a) * r, .08, .9); if (!mine.some(c => Math.hypot(c.x - x, c.y - y) < .22 * b.H)) break; }
  m.position.set(x - A / 2, .5 - y, .05); m.scale.setScalar(.01); scene.add(m); bonus.list.push({ p, m, x, y, k: b.H / .8 * 1.15, age: 0 });
}
function stepBonus(dt, now) {
  const B = bonus; B.t += dt; if (B.t > B.wait && !B.go) { B.go = true; say(''); for (const p of players) { p.anchor.shoulderY2 = close ? p.anchor.shoulderY : p.anchor.floor - (p.body.th + p.body.sn + p.body.T); coin(p); coin(p); } }
  $('bar').firstElementChild.style.transform = `scaleX(${clamp(1 - (B.t - B.wait) / B.time, 0, 1)})`;
  for (const c of [...B.list]) { c.age += dt; c.m.rotation.y = Math.sin(c.age * 4) * .7; c.m.scale.setScalar(c.k * Math.min(1, c.age * 5)); const J = seen(c.p.i, now); if (!J || c.age < .15) continue;
    for (const s of ['L', 'R']) { const w = J['wr' + s], e = J['el' + s], hx = w.x + (w.x - e.x) * .3, hy = w.y + (w.y - e.y) * .3; if (Math.hypot(hx - c.x, hy - c.y) < .105 * c.p.body.H) { scene.remove(c.m); B.list.splice(B.list.indexOf(c), 1); c.p.coins++; c.p.score += 20; sfx.coin(c.p.coins); burst(c.x - tr.aspect / 2, .5 - c.y, '#ffcb2e', 6, .1); coin(c.p); hud(); break; } } }
  if (B.t > B.wait + B.time) {
    const p = players[0], heart = n === 1 && p.coins >= NEED && p.lives < 3; if (heart) { p.lives++; sfx.heart(); } endBonus(); spawn(); hud(); $('count').textContent = heart ? 'A heart back! Now faster' : 'Now faster'; }
}
function endBonus() { bonus?.list.forEach(c => scene.remove(c.m)); bonus = null; }
function gameOver() {
  clearWall(); endBonus(); state = 'over'; speak(n === 1 ? `Game over. ${players[0].score} points` : players[0].score === players[1].score ? 'A draw!' : `Player ${players[0].score > players[1].score ? 1 : 2} wins!`); $('pop0').className = $('pop1').className = 'pop'; timer = 0; beat(false); sfx.end(); say(''); show('over');
  const walls = idx, [a, b] = players;
  if (n === 1) { const best = +localStorage.wallBest || 0; $('result').textContent = `${a.score} points`; $('line').textContent = `${walls - 3} walls cleared. ` + (a.score > best ? 'New best score!' : `Best: ${best}`); if (a.score > best) localStorage.wallBest = a.score; }
  else { $('result').textContent = a.score === b.score ? 'A draw!' : `Player ${a.score > b.score ? 1 : 2} wins!`; $('line').textContent = `Player 1: ${a.score}  |  Player 2: ${b.score}`; }
  const good = photos.filter(p => p.ok).sort((x, y) => y.fit - x.fit), bad = photos.filter(p => !p.ok), sel = [...bad.slice(-2), ...good, ...bad.slice(0, -2).reverse()].slice(0, 4).sort((x, y) => x.k - y.k);
  $('photos').replaceChildren(...sel.map(p => { const f = document.createElement('figure'), i = new Image(), c = document.createElement('figcaption'); i.src = p.src; i.alt = `${p.name}, wall ${p.k + 1}`; c.textContent = p.ok ? p.name : 'Bonk!'; f.append(i, c); return f; })); $('save').hidden = !sel.length; $('save').onclick = () => keep(sel);
}
async function keep(sel) { // one picture with the best moments, to save or send
  const c = document.createElement('canvas'), g = c.getContext('2d'), imgs = await Promise.all(sel.map(async p => { const i = new Image(); i.src = p.src; await i.decode(); return i; })), cols = sel.length > 1 ? 2 : 1, rows = Math.ceil(sel.length / cols), pw = 1000 / cols - 20, ph = pw * imgs[0].height / imgs[0].width;
  c.width = 1080; c.height = Math.round(330 + rows * (ph + 90)); g.fillStyle = '#ffc928'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#1b1408'; g.textAlign = 'center'; g.font = '86px "Rammetto One",sans-serif'; g.fillText('Fit the wall', 540, 130); g.font = '900 52px Nunito,sans-serif'; g.fillText($('result').textContent, 540, 215);
  imgs.forEach((im, i) => { const x = 40 + (i % cols) * (pw + 40), y = 260 + (i / cols | 0) * (ph + 90); g.fillStyle = '#fff'; g.fillRect(x - 12, y - 12, pw + 24, ph + 76); g.drawImage(im, x, y, pw, ph); g.fillStyle = '#1b1408'; g.font = '900 36px Nunito,sans-serif'; g.fillText(sel[i].ok ? sel[i].name : 'Bonk!', x + pw / 2, y + ph + 44); });
  c.toBlob(async b => { const f = new File([b], 'fit-the-wall.jpg', { type: 'image/jpeg' }); if (PHONE && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/jpeg', .9);
}
function hud() {
  players.forEach(p => { const e = $('p' + p.i); e.children[0].textContent = p.name; e.children[1].textContent = p.score; e.children[2].textContent = bonus ? `${p.coins} coins` : n === 1 ? '♥'.repeat(p.lives) + '♡'.repeat(3 - p.lives) : p.combo > 1 ? `${p.combo} in a row` : ''; }); $('hud').className = n === 2 ? 'duo' : 'solo'; $('p1').style.visibility = n === 2 ? '' : 'hidden';
}

/* ---------- frame loop ---------- */
let last = performance.now(), lastRaw = last, hold = 0, punch = 0, tipSaid = '', tipNew = '', tipAt = 0; const tint = new THREE.Color();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; clock += dt;
  slow += (Math.min(100, now - lastRaw) - slow) * .03; lastRaw = now; if (state === 'play' && slow > 27 && sharp > .55 && now - slowAt > 3000 && !document.hidden) { sharp *= .85; slowAt = now; layout(); }
  if (tr.turned) { tr.turned = false; useFrame(); layout(); toSetup(); } // phone was turned round: measure again
  if (PHONE && state === 'setup' && tr.count > 45 && tr.ms > 48) tr.lighten();
  if (tr.rgb) { tint.setRGB(...tr.rgb.map(v => clamp(v, .7, 1.35))); sky.color.lerp(tint, .03); } // wall light follows the light in your room
  if (state !== 'menu') {
    tr.hands = state === 'setup' || state === 'over';
    if (tr.update(now)) { frameTex.needsUpdate = maskTex.needsUpdate = true; fresh(now); }
  }
  step(dt, now); renderer.render(scene, camera); if (wall?.shot && !--wall.shot) snap(); overlay(now);
}
function fresh(now) { // runs once per camera picture
  for (const p of players) {
    const J = seen(p.i, now, 60); if (!J) continue;
    if (state === 'play') { const m = measure(J), leg = m.floor - mid(J.hipL, J.hipR).y; if (close || (m.feet && leg > .84 * (p.body.th + p.body.sn))) { p.live.push({ k: close ? m.sw : m.T, floor: m.floor, sy: m.sy }); if (p.live.length > 90) p.live.shift(); } }
    if (wall?.phase === 'come') { const t = wall.targets[p.i], r = judge(J, t); r.at = wall.t * wall.time; t.now = r; p.buf.push(r); p.buf = p.buf.filter(o => o.at > r.at - .32); if (r.pass && !p.was) sfx.lock(); p.was = r.pass; }
  }
}
function step(dt, now) {
  const play = state === 'play' || state === 'count'; cut.material.uniforms.a.value = play ? 1 : 0;
  shake = Math.max(0, shake - dt * 2.2); camera.position.x = Math.sin(now * .07) * .02 * shake; camera.position.y = Math.cos(now * .09) * .02 * shake; punch = Math.max(0, punch - dt * 3); camera.position.z = D - .05 * Math.sin(punch * Math.PI);
  for (let i = bits.length; i--;) { const b = bits[i]; b.life -= dt; b.v.y -= 3.6 * dt; b.position.addScaledVector(b.v, dt); b.rotation.x += b.w * dt; b.rotation.y += b.w * dt; if (b.life < 0) { scene.remove(b); b.material.dispose(); bits.splice(i, 1); } }
  if (paused) return;
  if (state === 'setup') {
    const msgs = players.map(p => check(p, now, dt)); const dark = tr.light < 38;
    const tip = dark ? 'Too dark. Turn on a light in front of you' : n === 1 || msgs[0] === msgs[1] ? msgs[0] : msgs.map((m, i) => `P${i + 1}: ${m}`).join('  |  '); $('tip').textContent = tip;
    if (tip !== tipNew) { tipNew = tip; tipAt = now; } else if (tip !== tipSaid && now - tipAt > 900 && !/Hold|Ready/.test(tip)) { tipSaid = tip; speak(tip.replaceAll('  |  ', '. ').replace(/P(\d):/g, 'Player $1,')); }
    $('close-tip').textContent = players.some(p => { const J = seen(p.i, now); return J && !measure(J).feet; }) ? 'No room to step back? Keep both hands up for 3 seconds to play with your upper body only.' : players.some(p => p.ok || p.tight && seen(p.i, now)) && players.some(p => p.tight) ? (n === 2 && tr.aspect < 1 ? 'Turn the phone sideways for more room and wider shapes.' : 'Step back a little more to get the wide shapes too.') : '';
    if (players.every(p => p.ok)) startGame();
  } else if (state === 'count') {
    const a = Math.floor(timer / .8); timer += dt; const b = Math.floor(timer / .8); if (b > a) { if (b < 3) { say(String(3 - b)); sfx.tick(); } else if (b === 3) { say('Go!'); sfx.go(); } else { say(''); state = 'play'; hud(); show(); beat(true); spawn(); } }
  } else if (state === 'play' && bonus) stepBonus(dt, now);
  else if (state === 'play' && wall) {
    const missing = players.find(p => !seen(p.i, now, 1300));
    if (missing && wall.phase === 'come') { say(n === 1 ? "I can't see you. Step back into view" : `I can't see player ${missing.i + 1}`, true); lostFor = 1; return; } if (lostFor) { lostFor = 0; say(''); }
    if (wall.phase === 'come') {
      wall.t += dt / wall.time; const left = (1 - wall.t) * wall.time; wall.mesh.position.z = Math.min(-.012, FAR * (1 - wall.t)); $('bar').firstElementChild.style.transform = `scaleX(${clamp(1 - wall.t, 0, 1)})`;
      if (left < -.12) decide(); // short grace makes up for camera delay
    } else {
      wall.t2 += dt; const t = wall.t2, m = wall.mesh;
      if (wall.phase === 'pass') { if (t > .08) m.position.z += dt * 4.2; if (t > Math.max(.6, 1 - idx * .03)) nextWall(); }
      else { if (t < .2) m.position.z = -.012 - Math.sin(t / .2 * Math.PI) * .12; if (t > .95) { m.position.y -= dt * (t - .9) * 9; m.rotation.x -= dt * 1.2; } if (t > 1.55) nextWall(); }
    }
  } else if (state === 'over') {
    timer += dt; if (timer > 2.5) { const up = players.some(p => handsUp(seen(p.i, now))); hold = up ? hold + dt : 0; $('raise').textContent = hold ? 'Hold it...' : 'Or raise both hands to play again'; if (hold > 1.4) { hold = 0; toSetup(); } } else $('raise').textContent = '';
  }
}

/* ---------- 2D drawing on top: target outline, hands, feet ---------- */
function overlay(now) {
  const g = ink, r = view.r || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); if (state === 'menu' || state === 'over') return;
  const k = view.s * r; g.setTransform(k, 0, 0, k, view.ox * r, view.oy * r); g.lineCap = g.lineJoin = 'round';
  if (wall && (wall.phase === 'come' || (wall.phase === 'bonk' && wall.t2 < .95))) {
    const ok = wall.targets.every(t => t.now?.pass); g.lineWidth = .016; g.strokeStyle = '#0007'; g.stroke(wall.path); g.lineWidth = .009; g.strokeStyle = ok ? '#52e07c' : '#fff'; g.fillStyle = ok ? '#52e07c26' : '#ffffff1c'; if (wall.phase === 'come') g.fill(wall.path, 'evenodd'); g.stroke(wall.path);
    wall.targets.forEach((t, i) => {
      const J = seen(i, now), H = t.body.H;
      for (const key of ['wrL', 'wrR', ...(close ? [] : ['anL', 'anR'])]) { const T = t.joints[key], v = t.now?.parts[key] ?? 0, hit = v > .55; g.beginPath(); g.arc(T.x, T.y, .034 * H, 0, 7); g.lineWidth = .007; g.strokeStyle = hit ? '#52e07c' : PCOL[i]; g.fillStyle = hit ? '#52e07cbb' : '#0000'; g.fill(); g.stroke(); }
      if (J) for (const key of ['wrL', 'wrR', ...(close ? [] : ['anL', 'anR'])]) { g.beginPath(); g.arc(J[key].x, J[key].y, .015 * H, 0, 7); g.fillStyle = PCOL[i]; g.fill(); g.lineWidth = .004; g.strokeStyle = '#fff'; g.stroke(); }
      if (t.now && (wall.t > .55 || wall.phase === 'bonk')) for (const o of t.now.out) { g.beginPath(); g.arc(o.x, o.y, .028 * H, 0, 7); g.fillStyle = '#ff4b3e99'; g.fill(); }
      if (n === 2 && wall.phase === 'come') tag(`P${i + 1}`, t.joints.head.x, Math.max(.05, t.joints.head.y - .15 * H), PCOL[i]);
    });
  }
  if (bonus) players.forEach((p, i) => { const J = seen(i, now); if (J) for (const s of ['L', 'R']) { const w = J['wr' + s], e = J['el' + s]; g.beginPath(); g.arc(w.x + (w.x - e.x) * .3, w.y + (w.y - e.y) * .3, .045 * p.body.H, 0, 7); g.lineWidth = .009; g.strokeStyle = PCOL[i]; g.stroke(); } });
  if (state === 'setup') {
    if (n === 2) { g.setLineDash([.02, .025]); g.lineWidth = .006; g.strokeStyle = '#fff9'; g.beginPath(); g.moveTo(tr.aspect / 2, .2); g.lineTo(tr.aspect / 2, .82); g.stroke(); g.setLineDash([]); }
    players.forEach((p, i) => { const J = seen(i, now); if (!J) return; const col = p.ok ? '#52e07c' : PCOL[i];
      g.lineWidth = .012; g.strokeStyle = col; g.beginPath(); for (const c of [['wrL', 'elL', 'shL', 'shR', 'elR', 'wrR'], ['shL', 'hipL', 'hipR', 'shR'], ['hipL', 'knL', 'anL'], ['hipR', 'knR', 'anR']]) c.forEach((key, j) => { if (J[key].v < .6) return; j && J[c[j - 1]].v >= .6 ? g.lineTo(J[key].x, J[key].y) : g.moveTo(J[key].x, J[key].y); }); g.stroke();
      if (p.prog && !p.ok) { g.beginPath(); g.lineWidth = .018; g.strokeStyle = '#52e07c'; g.arc(J.head.x, J.head.y, .1, -Math.PI / 2, -Math.PI / 2 + p.prog * Math.PI * 2); g.stroke(); } });
  }
}
function tag(t, x, y, c) { ink.save(); ink.translate(x, y); ink.scale(.001, .001); ink.font = '900 46px Nunito,sans-serif'; ink.textAlign = 'center'; ink.lineWidth = 12; ink.strokeStyle = '#000a'; ink.strokeText(t, 0, 0); ink.fillStyle = c; ink.fillText(t, 0, 0); ink.restore(); }

/* ---------- menu picture: a foam wall with real game holes in it ---------- */
function drawArt() {
  if (state !== 'menu') return; const w = innerWidth, h = innerHeight, narrow = w < 860 && w < h * 1.2, H = narrow ? .36 : .6, A = w / h, set = narrow ? [[0, .5, .42]] : A > 1.5 ? [[1, A * .6, .93], [9, A * .845, .93]] : [[1, A * .76, .9]];
  const L = set.flatMap(([i, x, floor]) => outlines([bodySDF(buildJoints(POSES[i], defaultBody(narrow ? H : H * Math.min(1, A / 1.7)), { x: narrow ? A / 2 : x, floor }), H, .02)], 0, 0, A, 1, .006)), d = svgPath(L), full = `M0 0H${A}V1H0Z${d}`;
  $('art').setAttribute('viewBox', `0 0 ${A} 1`); $('art').innerHTML = `<defs><pattern id="s" width=".3" height=".3" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width=".3" height=".3" fill="#ffc928"/><rect width=".15" height=".3" fill="#ffd048"/></pattern><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b5563"/><stop offset="1" stop-color="#06343d"/></linearGradient></defs><rect width="${A}" height="1" fill="url(#g)"/><path d="${full}" transform="translate(.022 .026)" fill="#b87806" fill-rule="evenodd"/><path d="${full}" fill="url(#s)" fill-rule="evenodd"/>`;
}

/* ---------- controls ---------- */
$('one').onclick = () => begin(1); $('two').onclick = () => begin(2); $('again').onclick = () => toSetup();
$('home').onclick = () => { tr.stop(); endBonus(); lock?.release?.(); clearWall(); state = 'menu'; room.visible = edge.visible = cut.visible = false; show('menu'); $('cam').hidden = true; layout(); };
const pause = () => { if (state !== 'play') return; paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; say(paused ? 'Paused' : '', true); beat(!paused); };
$('pause').onclick = pause; const mute = () => { wake(); toggleMute(); label(); }, label = () => $('mute').textContent = isMuted() ? 'Sound off' : 'Sound on'; $('mute').onclick = mute; label();
$('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
$('cam').onchange = async () => { localStorage.wallCam = $('cam').value; try { await tr.start($('cam').value); useFrame(); layout(); toSetup(); } catch (e) { say('That camera did not start. Choose another one', true); } };
addEventListener('keydown', e => { if (e.target.tagName === 'SELECT') return; if (e.key === 'p' || e.key === 'Escape') pause(); if (e.key === 'm') mute(); if (e.key === 'f') $('full').click(); });
addEventListener('resize', layout); screen.orientation?.addEventListener?.('change', () => setTimeout(layout, 350));
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'play' && !paused) pause(); } else if (state !== 'menu') { keepAwake(); if (!isMuted()) wake(); if (!SIM) tr.wakeUp().catch(() => say('The camera stopped. Load the page again', true)); } });
$('full').hidden = !document.fullscreenEnabled; $('status').textContent = HINT;
layout();
const loop = t => { requestAnimationFrame(loop); frame(t); }; requestAnimationFrame(loop);
window.game = { tr, get s() { return { state, idx, n, close, players, wall, bonus, sharp, slow, paused, ms: tr.ms }; }, frame };
