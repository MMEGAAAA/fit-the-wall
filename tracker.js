// Camera + MediaPipe body tracking. Gives smoothed joints per player and a cutout mask, in stage units.
import { buildJoints, defaultBody, bodySDF, outlines, READY, STAND } from './poses.js';
const VER = '1.5.0', CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = m => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/1/pose_landmarker_${m}.task`;
const MAP = { head: 0, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28 };
const q = new URLSearchParams(location.search);
export const PHONE = q.has('phone') || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);

class Smooth { // One-Euro filter: steady when you hold still, instant when you move
  constructor() { this.x = null; this.dx = 0; }
  next(v, dt) {
    if (this.x === null || dt > .5) { this.x = v; this.dx = 0; return v; }
    const al = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += al(1.5) * ((v - this.x) / dt - this.dx);
    this.x += al(2.2 + 9 * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

export class Tracker {
  constructor() {
    this.video = document.createElement('video'); this.video.playsInline = this.video.autoplay = this.video.muted = true; this.video.setAttribute('playsinline', '');
    this.video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1'; document.body.append(this.video); // iPhones only keep a video running when it is on the page
    this.frame = document.createElement('canvas'); this.ctx = this.frame.getContext('2d');
    this.tiny = document.createElement('canvas'); this.tiny.width = 32; this.tiny.height = 18; this.tctx = this.tiny.getContext('2d', { willReadFrequently: true });
    this.aspect = 16 / 9; this.slots = []; this.locked = false; this.gain = 1; this.light = 128; this.count = 0; this.ms = 0; this.lastT = 0; this.setPlayers(1);
  }
  setPlayers(n) {
    this.n = n; this.locked = false;
    this.slots = Array.from({ length: n }, () => ({ J: null, seen: -1e9, c: null, f: {} }));
    if (this.lm) this.lm.setOptions({ numPoses: n });
  }
  async load(model = q.get('model') || 'full') {
    this.model = model; const { PoseLandmarker, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = delegate => PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL(model), delegate }, runningMode: 'VIDEO', numPoses: this.n,
      minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: true });
    let lm; try { lm = await make('GPU'); } catch (e) { console.warn('GPU tracking unavailable, using CPU', e); lm = await make('CPU'); }
    const old = this.lm; this.lm = lm; this.rd = null; lm.setOptions({ numPoses: this.n }); old?.close();
  }
  // Slow phone: change to the lighter tracking model so the game stays smooth.
  lighten() { if (this.model === 'full' && !q.get('model')) this.load('lite').catch(e => console.warn('Lighter tracking did not load', e)); }
  async start(deviceId) {
    this.stop();
    if (q.get('video')) { this.video.src = q.get('video'); this.video.loop = true; await this.video.play(); }
    else {
      // Phones: 4:3 is the full camera sensor, so more of the room fits and you can stand closer.
      const base = { width: { ideal: PHONE ? 960 : 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
      const ask = v => navigator.mediaDevices.getUserMedia({ audio: false, video: v });
      try { this.stream = await ask(deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: 'user' }); }
      catch (e) { if (!deviceId || e.name === 'NotAllowedError') throw e; this.stream = await ask(base); }
      this.video.srcObject = this.stream; await this.video.play();
      this.deviceId = this.stream.getVideoTracks()[0].getSettings().deviceId;
    }
    this.fit();
  }
  fit() {
    const w = this.video.videoWidth, h = this.video.videoHeight, s = Math.min(1, (PHONE ? 960 : 1280) / Math.max(w, h));
    this.vw = w; this.vh = h; this.setSize(Math.round(w * s), Math.round(h * s));
  }
  // Phones pause or end the camera when the game goes to the background.
  async wakeUp() {
    if (!this.stream) return; if (this.stream.getVideoTracks()[0].readyState === 'ended') await this.start(this.deviceId); else await this.video.play();
  }
  setSize(w, h) {
    this.frame.width = w; this.frame.height = h; this.aspect = w / h;
    const k = Math.min(.5, 384 / Math.max(w, h)); this.mw = Math.round(w * k); this.mh = Math.round(h * k); this.mask = new Uint8Array(this.mw * this.mh);
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
  async cameras() { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); }

  // Returns true when a new camera picture was processed.
  update(now) {
    const v = this.video; if (!this.lm || v.readyState < 2 || v.currentTime === this.lastT) return false;
    this.lastT = v.currentTime; if (v.videoWidth !== this.vw || v.videoHeight !== this.vh) { this.fit(); this.turned = true; return false; } // phone was turned
    if (this.count++ % 20 === 0) this.checkLight();
    const c = this.ctx, { width: w, height: h } = this.frame; c.drawImage(v, 0, 0, w, h);
    if (this.gain > 1.05) { c.globalCompositeOperation = 'lighter'; for (let g = this.gain - 1; g > .02; g--) { c.globalAlpha = Math.min(1, g); c.drawImage(v, 0, 0, w, h); } c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; } // brighten a dark room (works on iPhone too)
    const t0 = performance.now();
    this.lm.detectForVideo(this.frame, now, r => { this.readMasks(r.segmentationMasks); this.assign(r.landmarks, now); });
    this.ms += (performance.now() - t0 - this.ms) * .1;
    return true;
  }
  checkLight() {
    this.tctx.drawImage(this.video, 0, 0, 32, 18); const d = this.tctx.getImageData(0, 0, 32, 18).data; let s = 0; const rgb = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { s += .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; rgb[0] += d[i]; rgb[1] += d[i + 1]; rgb[2] += d[i + 2]; }
    this.light = s / 576; this.rgb = rgb.map(v => v / Math.max(1, s)); const g = this.light < 85 ? Math.min(2.2, 105 / Math.max(this.light, 20)) : 1; this.gain += (g - this.gain) * .5;
  }
  readMasks(ms) {
    const { mw, mh, mask } = this; let first = true;
    for (const m of ms || []) {
      let a, stride, sx, sy, row;
      if (m.hasWebGLTexture() && (a = this.maskPixels(m))) { stride = 4; sx = sy = 1; row = mw; }
      else { a = m.getAsUint8Array(); stride = 1; sx = m.width / mw; sy = m.height / mh; row = m.width; }
      for (let y = 0, o = 0; y < mh; y++) { const r = (y * sy | 0) * row; for (let x = 0; x < mw; x++, o++) {
        const n = a[(r + (x * sx | 0)) * stride]; mask[o] = first ? mask[o] * .3 + n * .7 : Math.max(mask[o], n); } }
      first = false;
    }
    if (first) for (let i = 0; i < mask.length; i++) mask[i] *= .8;
  }
  // Reads a mask texture through a tiny shader. The library's own read fails on some Macs.
  maskPixels(m) {
    const gl = m.canvas?.getContext('webgl2'); if (!gl) return null; const { mw, mh } = this, G = k => gl.getParameter(gl[k]);
    const s = { fb: G('FRAMEBUFFER_BINDING'), vp: G('VIEWPORT'), pr: G('CURRENT_PROGRAM'), va: G('VERTEX_ARRAY_BINDING'), at: G('ACTIVE_TEXTURE'), pb: G('PIXEL_PACK_BUFFER_BINDING'), on: ['BLEND', 'SCISSOR_TEST', 'DEPTH_TEST', 'CULL_FACE', 'STENCIL_TEST'].filter(k => gl.isEnabled(gl[k])) };
    gl.activeTexture(gl.TEXTURE0); const oldTex = G('TEXTURE_BINDING_2D');
    let r = this.rd; if (!r || r.gl !== gl || r.w !== mw || r.h !== mh) {
      const sh = (t, c) => { const o = gl.createShader(t); gl.shaderSource(o, '#version 300 es\nprecision highp float;' + c); gl.compileShader(o); return o; };
      r = this.rd = { gl, w: mw, h: mh, p: gl.createProgram(), va: gl.createVertexArray(), fb: gl.createFramebuffer(), t: gl.createTexture(), px: new Uint8Array(mw * mh * 4) };
      gl.attachShader(r.p, sh(gl.VERTEX_SHADER, 'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'));
      gl.attachShader(r.p, sh(gl.FRAGMENT_SHADER, 'uniform sampler2D t;uniform vec2 s;out vec4 o;void main(){vec2 z=vec2(textureSize(t,0));o=vec4(texelFetch(t,ivec2(gl_FragCoord.xy/s*z),0).r,0.,0.,1.);}')); gl.linkProgram(r.p);
      gl.bindTexture(gl.TEXTURE_2D, r.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, mw, mh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, r.t, 0);
    }
    for (const k of s.on) gl.disable(gl[k]);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, r.fb); gl.viewport(0, 0, mw, mh); gl.useProgram(r.p); gl.bindVertexArray(r.va); gl.bindTexture(gl.TEXTURE_2D, m.getAsWebGLTexture());
    gl.uniform2f(gl.getUniformLocation(r.p, 's'), mw, mh); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, mw, mh, gl.RGBA, gl.UNSIGNED_BYTE, r.px);
    for (const k of s.on) gl.enable(gl[k]);
    gl.bindTexture(gl.TEXTURE_2D, oldTex); gl.activeTexture(s.at); gl.bindVertexArray(s.va); gl.useProgram(s.pr); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, s.pb); gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb); gl.viewport(...s.vp);
    return r.px;
  }
  assign(list, now) {
    const A = this.aspect, c = [];
    for (const l of list) {
      const p = { x: (1 - (l[11].x + l[12].x) / 2) * A, y: (l[11].y + l[12].y) / 2, size: Math.hypot((l[11].x - l[12].x) * A, l[11].y - l[12].y) + Math.hypot(((l[11].x + l[12].x) - (l[23].x + l[24].x)) / 2 * A, ((l[11].y + l[12].y) - (l[23].y + l[24].y)) / 2), l };
      if (!c.some(o => Math.hypot(o.x - p.x, o.y - p.y) < .35 * o.size)) c.push(p); // same body found twice
    }
    c.sort((a, b) => b.size - a.size); c.length = Math.min(c.length, this.n);
    const S = this.slots, put = (i, p) => p && this.feed(S[i], p, now), d = (i, p) => S[i].c ? Math.abs(S[i].c.x - p.x) : Math.abs((i + .5) * A / this.n - p.x);
    if (this.n === 1) return put(0, c[0]);
    if (c.length === 2) {
      let straight = c[0].x < c[1].x; if (this.locked) straight = d(0, c[0]) + d(1, c[1]) <= d(0, c[1]) + d(1, c[0]);
      put(0, c[straight ? 0 : 1]); put(1, c[straight ? 1 : 0]);
    } else if (c.length === 1) put(this.locked ? (d(0, c[0]) <= d(1, c[0]) ? 0 : 1) : (c[0].x < A / 2 ? 0 : 1), c[0]);
  }
  feed(s, p, now) {
    const dt = Math.max(.001, (now - s.seen) / 1000); if (dt > .5) s.f = {};
    s.seen = now; s.c = { x: p.x, y: p.y }; const J = {};
    for (const k in MAP) {
      const a = p.l[MAP[k]], f = s.f[k] ||= [new Smooth(), new Smooth()];
      J[k] = { x: f[0].next((1 - a.x) * this.aspect, dt), y: f[1].next(a.y, dt), v: a.visibility ?? 1 };
    }
    s.J = J;
  }
}

// Pretend players for testing without a camera (?sim=1).
export class SimTracker extends Tracker {
  async load() { this.lm = null; }
  async start() { this.setSize(...(q.get('size') || '1280x720').split('x').map(Number)); this.cur = []; this.mc = document.createElement('canvas'); this.mc.width = this.mw; this.mc.height = this.mh; this.mctx = this.mc.getContext('2d', { willReadFrequently: true }); }
  async cameras() { return []; }
  update(now) {
    if (now - this.lastT < 32) return false; const dt = Math.min(.1, (now - this.lastT) / 1000); this.lastT = now;
    const g = this.ctx, W = this.frame.width, H = this.frame.height, bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#b9a58c'); bg.addColorStop(.78, '#cdbba0'); bg.addColorStop(.8, '#7b5c43'); bg.addColorStop(1, '#5f4532');
    g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = '#e8eef0'; g.fillRect(W * .12, H * .12, W * .17, H * .36); g.fillStyle = '#48606a'; g.fillRect(W * .73, H * .46, W * .23, H * .32);
    this.mctx.clearRect(0, 0, this.mw, this.mh); const list = [];
    for (let i = 0; i < this.n; i++) {
      const h = Math.min(this.n === 1 ? .74 : .7 - i * .06, (this.aspect / this.n - .06) / .97), tgt = this.targets?.[i], miss = this.miss?.(i), body = defaultBody(h);
      const want = tgt && !miss ? tgt.joints : buildJoints(this.hands ? READY : STAND, body, { x: this.aspect * (this.n === 1 ? .5 : i ? .75 : .25), floor: .92 });
      const c = this.cur[i] ||= structuredClone(want);
      for (const k in want) { c[k].x += (want[k].x - c[k].x) * Math.min(1, dt * 5); c[k].y += (want[k].y - c[k].y) * Math.min(1, dt * 5); }
      const path = new Path2D(svg(outlines([bodySDF(c, h, 0)], 0, 0, this.aspect, 1, .012)));
      g.save(); g.scale(H, H); g.translate(this.aspect, 0); g.scale(-1, 1); g.fillStyle = i ? '#3c6e8f' : '#8f3c4d'; g.fill(path); g.fillStyle = '#e2b08a'; for (const k of ['head', 'haL', 'haR']) { g.beginPath(); g.arc(c[k].x, c[k].y, k === 'head' ? .06 * h : .03 * h, 0, 7); g.fill(); } g.restore();
      this.mctx.save(); this.mctx.scale(this.mh, this.mh); this.mctx.translate(this.aspect, 0); this.mctx.scale(-1, 1); this.mctx.fill(path); this.mctx.restore();
      const l = []; for (const k in MAP) l[MAP[k]] = { x: 1 - c[k].x / this.aspect, y: c[k].y, visibility: 1 }; list.push(l);
    }
    const d = this.mctx.getImageData(0, 0, this.mw, this.mh).data; for (let i = 0; i < this.mask.length; i++) this.mask[i] = d[i * 4 + 3];
    this.assign(this.gone ? list.slice(1) : list, now); return true;
  }
}
const svg = l => l.map(o => 'M' + o.pts.map(p => p.join(' ')).join('L') + 'Z').join('');
