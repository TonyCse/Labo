import { create } from 'zustand';

// Sons de la fin du parcours (ballon, cartes), synthétisés en WebAudio (aucun fichier). Coupés par
// défaut ; le choix (bouton « Son » du menu principal) est mémorisé. Le contexte audio naît au premier
// clic sur ce bouton (geste de l'utilisateur, exigé par les navigateurs).

const STORAGE_KEY = 'labo:sound';

export const useSound = create<{ enabled: boolean }>(() => ({ enabled: false }));

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (!useSound.getState().enabled) return null;
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noise) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** Préférence mémorisée (le contexte audio, lui, attend un geste). */
export function initSound() {
  try {
    if (window.localStorage.getItem(STORAGE_KEY) === 'on') useSound.setState({ enabled: true });
  } catch {
    // Stockage indisponible : son coupé
  }
}

export function setSoundEnabled(enabled: boolean) {
  useSound.setState({ enabled });
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Préférence non mémorisée
  }
  if (enabled) audio();
  else void context?.suspend();
}

/** Enveloppe percussive sur un gain. */
function envelope(ctx: AudioContext, peak: number, attack: number, decay: number, at = ctx.currentTime) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  gain.connect(ctx.destination);
  return gain;
}

function noiseBurst(ctx: AudioContext, filter: BiquadFilterNode, gain: GainNode, duration: number, at = ctx.currentTime) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  source.connect(filter).connect(gain);
  source.start(at, Math.random() * 0.5, duration);
}

/** POP : claquement de bruit filtré, coup sourd en dessous. */
export function playPop() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(5200, now);
  filter.frequency.exponentialRampToValueAtTime(380, now + 0.22);
  noiseBurst(ctx, filter, envelope(ctx, 0.9, 0.002, 0.24), 0.3);
  const thump = ctx.createOscillator();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(150, now);
  thump.frequency.exponentialRampToValueAtTime(42, now + 0.18);
  thump.connect(envelope(ctx, 0.7, 0.004, 0.2));
  thump.start(now);
  thump.stop(now + 0.26);
}

/** Couinement du latex qui se tend (un palier de gonflage) ; `pitch` monte avec la taille. */
export function playSqueak(pitch = 1) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const base = 520 * pitch;
  osc.frequency.setValueAtTime(base, now);
  osc.frequency.linearRampToValueAtTime(base * 1.45, now + 0.09);
  osc.frequency.linearRampToValueAtTime(base * 1.2, now + 0.16);
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 38;
  const depth = ctx.createGain();
  depth.gain.value = base * 0.04;
  vibrato.connect(depth).connect(osc.frequency);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = base * 2.2;
  band.Q.value = 6;
  osc.connect(band).connect(envelope(ctx, 0.16, 0.015, 0.16));
  osc.start(now);
  vibrato.start(now);
  osc.stop(now + 0.2);
  vibrato.stop(now + 0.2);
}

/** « Toc » : la punaise se plante. */
export function playToc() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1700, now);
  osc.frequency.exponentialRampToValueAtTime(900, now + 0.05);
  osc.connect(envelope(ctx, 0.35, 0.001, 0.07));
  osc.start(now);
  osc.stop(now + 0.1);
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 2500;
  noiseBurst(ctx, filter, envelope(ctx, 0.25, 0.001, 0.025), 0.04);
}

/** « Pouf » d'air soufflé dans le ballon. */
export function playPuff() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(700, now);
  filter.frequency.exponentialRampToValueAtTime(1600, now + 0.2);
  filter.Q.value = 0.8;
  noiseBurst(ctx, filter, envelope(ctx, 0.3, 0.04, 0.22), 0.3);
}

/** Petit glissando ascendant : le ballon de remerciement s'envole. */
export function playWhee() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(440, now);
  osc.frequency.exponentialRampToValueAtTime(1320, now + 0.45);
  osc.connect(envelope(ctx, 0.12, 0.03, 0.5));
  osc.start(now);
  osc.stop(now + 0.6);
}

/** Carte qui claque en se posant (papier). */
export function playFlick(pitch = 1) {
  const ctx = audio();
  if (!ctx) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2600 * pitch;
  filter.Q.value = 1.4;
  noiseBurst(ctx, filter, envelope(ctx, 0.32, 0.001, 0.045), 0.06);
}

/** Battage : une rafale de claquements qui ralentit. */
export function playRiffle(duration = 0.7) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const count = 22;
  for (let i = 0; i < count; i++) {
    const t = now + duration * Math.pow(i / count, 1.25);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2200 + (i % 3) * 400;
    filter.Q.value = 1.2;
    noiseBurst(ctx, filter, envelope(ctx, 0.16, 0.001, 0.02, t), 0.03, t);
  }
}

/** Bris de verre (T1) : claquement sourd, fracas aigu, puis éclats qui tintent en retombant. */
export function playShatter() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const thump = ctx.createOscillator();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(120, now);
  thump.frequency.exponentialRampToValueAtTime(38, now + 0.2);
  thump.connect(envelope(ctx, 0.6, 0.003, 0.22));
  thump.start(now);
  thump.stop(now + 0.3);
  const crash = ctx.createBiquadFilter();
  crash.type = 'highpass';
  crash.frequency.setValueAtTime(1800, now);
  noiseBurst(ctx, crash, envelope(ctx, 0.55, 0.002, 0.42), 0.5);
  for (let i = 0; i < 14; i++) {
    const t = now + 0.05 + Math.pow(Math.random(), 1.6) * 1.4;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3200 + Math.random() * 4200;
    osc.connect(envelope(ctx, 0.05 + Math.random() * 0.06, 0.001, 0.05 + Math.random() * 0.12, t));
    osc.start(t);
    osc.stop(t + 0.25);
  }
}
