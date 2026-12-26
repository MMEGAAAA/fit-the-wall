// All sounds are made in code, no files.
let ac, out, music, muted = localStorage.wallMute === '1';
const T = () => ac.currentTime;
export function wake() { if (!ac) { ac = new (window.AudioContext || webkitAudioContext)(); out = ac.createDynamicsCompressor(); const g = ac.createGain(); g.gain.value = .8; out.connect(g).connect(ac.destination); } ac.resume(); if (muted) ac.suspend(); if (!talk && window.speechSynthesis) { talk = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } }
// The game talks, because a phone screen is small from 3 metres away.
let talk = false;
export function speak(t) { if (!talk || muted) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 1.15; speechSynthesis.speak(u); }
export function toggleMute() { muted = !muted; localStorage.wallMute = muted ? '1' : '0'; if (ac) muted ? ac.suspend() : ac.resume(); if (muted) window.speechSynthesis?.cancel(); return muted; }
export const isMuted = () => muted;
function tone(f, d = .15, { type = 'triangle', vol = .25, at = 0, to } = {}) {
  if (!ac || muted) return; const o = ac.createOscillator(), g = ac.createGain(), t = T() + at; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d + .02);
}
function noise(d, { f = 800, to = f, vol = .3, at = 0, type = 'bandpass', Q = .8 } = {}) {
  if (!ac || muted) return; const b = ac.createBuffer(1, ac.sampleRate * d, ac.sampleRate), a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(), q = ac.createBiquadFilter(), g = ac.createGain(), t = T() + at; s.buffer = b; q.type = type; q.Q.value = Q; q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); s.connect(q).connect(g).connect(out); s.start(t);
}
export const sfx = {
  tick: () => tone(660, .1), go: () => { tone(880, .35, { vol: .3 }); tone(1320, .35, { vol: .15 }); },
  ready: () => { tone(523, .12); tone(784, .2, { at: .1 }); },
  spawn: () => tone(220, .2, { type: 'square', vol: .06, to: 330 }),
  pass: s => { [523, 659, 784, 1047].slice(0, s + 1).forEach((f, i) => tone(f, .28, { at: i * .06, vol: .22 })); noise(.5, { f: 500, to: 3500, vol: .25 }); },
  bonk: () => { tone(150, .35, { type: 'sine', vol: .7, to: 45 }); noise(.25, { f: 900, to: 200, vol: .5, type: 'lowpass' }); tone(330, .4, { type: 'sawtooth', vol: .07, at: .15, to: 160 }); },
  end: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, .5, { at: i * .11, vol: .2 })),
  coin: k => { tone(988 * 1.03 ** k, .08, { type: 'square', vol: .08 }); tone(1319 * 1.03 ** k, .25, { type: 'square', vol: .08, at: .07 }); },
  heart: () => [659, 880, 1319].forEach((f, i) => tone(f, .3, { at: i * .1, vol: .22 })),
  lock: () => tone(1175, .07, { vol: .08 }),
};
let bpm = 112;
export const tempo = v => { bpm = v; };
export function beat(on) {
  clearInterval(music); music = null; if (!on) return; let n = 0, next = 0; const bass = [98, 98, 117, 98, 131, 98, 117, 87];
  music = setInterval(() => { if (!ac || muted) return; const s = 30 / bpm; if (next < T()) next = T() + .02;
    while (next < T() + .15) { const at = next - T(); if (n % 2 === 0) tone(110, .14, { type: 'sine', vol: .28, to: 42, at }); else noise(.05, { f: 7000, vol: .05, at, type: 'highpass' }); tone(bass[(n >> 1) % 8], s * .8, { type: 'square', vol: .035, at }); next += s; n++; } }, 50);
}
