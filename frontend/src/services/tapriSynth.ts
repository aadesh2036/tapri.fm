export interface SynthUpdateParams {
  musicActive: boolean;
  kettleActive: boolean;
  windActive: boolean;
  volume: number; // 0..1
  trackIndex: number;
}

const PROGRESSIONS: number[][][] = [
  // Track 0: Dm9 -> G13 -> Cmaj9 -> A7sus4
  [
    [146.83, 174.61, 220.0, 261.63, 329.63],
    [98.0, 174.61, 220.0, 246.94, 329.63],
    [130.81, 164.81, 196.0, 246.94, 293.66],
    [110.0, 164.81, 196.0, 246.94, 293.66],
  ],
  // Track 1: Fm9 -> Bb13 -> Ebmaj9 -> Cm9
  [
    [174.61, 207.65, 261.63, 311.13, 392.0],
    [116.54, 207.65, 261.63, 293.66, 392.0],
    [155.56, 196.0, 233.08, 293.66, 349.23],
    [130.81, 155.56, 196.0, 233.08, 293.66],
  ],
  // Track 2: Em9 -> A13 -> Dmaj9 -> Bm7
  [
    [164.81, 196.0, 246.94, 293.66, 369.99],
    [110.0, 196.0, 246.94, 277.18, 369.99],
    [146.83, 185.0, 220.0, 277.18, 329.63],
    [123.47, 146.83, 185.0, 220.0, 293.66],
  ],
  // Track 3: Am9 -> D9 -> Gmaj9 -> E7sus4
  [
    [110.0, 130.81, 164.81, 196.0, 246.94],
    [146.83, 185.0, 220.0, 261.63, 329.63],
    [196.0, 246.94, 293.66, 369.99, 440.0],
    [164.81, 220.0, 246.94, 293.66, 369.99],
  ],
  // Track 4: F#m9 -> B13 -> Emaj9 -> C#m7
  [
    [185.0, 220.0, 277.18, 329.63, 415.3],
    [123.47, 220.0, 277.18, 311.13, 415.3],
    [164.81, 207.65, 246.94, 311.13, 369.99],
    [138.59, 164.81, 207.65, 246.94, 329.63],
  ],
  // Track 5: Cm9 -> F13 -> Bbmaj9 -> G7sus4
  [
    [130.81, 155.56, 196.0, 233.08, 293.66],
    [174.61, 220.0, 261.63, 311.13, 392.0],
    [116.54, 146.83, 174.61, 220.0, 261.63],
    [196.0, 261.63, 293.66, 349.23, 440.0],
  ],
  // Track 6: Bm9 -> E13 -> Amaj9 -> F#m7
  [
    [123.47, 146.83, 185.0, 220.0, 277.18],
    [164.81, 207.65, 246.94, 277.18, 369.99],
    [110.0, 138.59, 164.81, 207.65, 246.94],
    [185.0, 220.0, 277.18, 329.63, 415.3],
  ],
  // Track 7: Gm9 -> C13 -> Fmaj9 -> D7sus4
  [
    [196.0, 233.08, 293.66, 349.23, 440.0],
    [130.81, 174.61, 220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63, 329.63, 392.0],
    [146.83, 196.0, 220.0, 261.63, 329.63],
  ],
];

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
  }
  return buffer;
}

function createVinylCrackleBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < length; i += 1) {
    const r = Math.random();
    if (r > 0.9986) {
      data[i] = (Math.random() * 2 - 1) * 0.45;
    } else if (r > 0.995) {
      data[i] = (Math.random() * 2 - 1) * 0.12;
    } else {
      data[i] = (Math.random() * 2 - 1) * 0.012;
    }
  }
  return buffer;
}

export class TapriLofiSynth {
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private epFilter: BiquadFilterNode | null = null;
  private kettleBus: GainNode | null = null;
  private windBus: GainNode | null = null;

  private activeSources: AudioScheduledSourceNode[] = [];
  private chordTimer: number | null = null;
  private chordStep = 0;
  private isMusicRunning = false;
  private currentTrackIndex = 0;
  private disposed = false;

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;

    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;

    const ctx = new Ctor();
    this.ctx = ctx;

    // 1. Music bus + warm low-pass electric piano tone shaper + vinyl crackle
    const musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(ctx.destination);
    this.musicBus = musicBus;

    const epFilter = ctx.createBiquadFilter();
    epFilter.type = 'lowpass';
    epFilter.frequency.value = 820;
    epFilter.Q.value = 0.7;
    epFilter.connect(musicBus);
    this.epFilter = epFilter;

    const crackleSrc = ctx.createBufferSource();
    crackleSrc.buffer = createVinylCrackleBuffer(ctx, 3);
    crackleSrc.loop = true;
    const crackleFilter = ctx.createBiquadFilter();
    crackleFilter.type = 'bandpass';
    crackleFilter.frequency.value = 1850;
    crackleFilter.Q.value = 1.1;
    const crackleGain = ctx.createGain();
    crackleGain.gain.value = 0.045;
    crackleSrc.connect(crackleFilter);
    crackleFilter.connect(crackleGain);
    crackleGain.connect(musicBus);
    crackleSrc.start();
    this.activeSources.push(crackleSrc);

    // 2. Kettle boil bus (filtered pink noise + gentle bubbling modulation)
    const kettleBus = ctx.createGain();
    kettleBus.gain.value = 0;
    kettleBus.connect(ctx.destination);
    this.kettleBus = kettleBus;

    const kettleSrc = ctx.createBufferSource();
    kettleSrc.buffer = createPinkNoiseBuffer(ctx, 4);
    kettleSrc.loop = true;

    const kettleLowpass = ctx.createBiquadFilter();
    kettleLowpass.type = 'lowpass';
    kettleLowpass.frequency.value = 1400;
    const kettleBand = ctx.createBiquadFilter();
    kettleBand.type = 'bandpass';
    kettleBand.frequency.value = 660;
    kettleBand.Q.value = 0.65;

    const kettleModGain = ctx.createGain();
    kettleModGain.gain.value = 0.85;
    const kettleLfo = ctx.createOscillator();
    kettleLfo.frequency.value = 0.22;
    const kettleLfoDepth = ctx.createGain();
    kettleLfoDepth.gain.value = 0.14;
    kettleLfo.connect(kettleLfoDepth);
    kettleLfoDepth.connect(kettleModGain.gain);

    kettleSrc.connect(kettleLowpass);
    kettleLowpass.connect(kettleBand);
    kettleBand.connect(kettleModGain);
    kettleModGain.connect(kettleBus);

    kettleSrc.start();
    kettleLfo.start();
    this.activeSources.push(kettleSrc, kettleLfo);

    // 3. Winter wind bus (sweeping bandpass pink noise)
    const windBus = ctx.createGain();
    windBus.gain.value = 0;
    windBus.connect(ctx.destination);
    this.windBus = windBus;

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = createPinkNoiseBuffer(ctx, 5);
    windSrc.loop = true;

    const windBand = ctx.createBiquadFilter();
    windBand.type = 'bandpass';
    windBand.frequency.value = 340;
    windBand.Q.value = 2.6;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.11;
    const windLfoDepth = ctx.createGain();
    windLfoDepth.gain.value = 155;
    windLfo.connect(windLfoDepth);
    windLfoDepth.connect(windBand.frequency);

    windSrc.connect(windBand);
    windBand.connect(windBus);

    windSrc.start();
    windLfo.start();
    this.activeSources.push(windSrc, windLfo);

    return ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore if gesture requirement not yet met
      }
    }
  }

  update(params: SynthUpdateParams): void {
    const anyActive = params.musicActive || params.kettleActive || params.windActive;
    if (!this.ctx && !anyActive) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (anyActive && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const vol = Math.max(0, Math.min(1, params.volume));

    if (this.musicBus) {
      const targetMusic = params.musicActive ? vol * 0.42 : 0;
      this.musicBus.gain.setTargetAtTime(targetMusic, now, 0.08);
    }

    if (this.kettleBus) {
      const targetKettle = params.kettleActive ? vol * 0.28 : 0;
      this.kettleBus.gain.setTargetAtTime(targetKettle, now, 0.08);
    }

    if (this.windBus) {
      const targetWind = params.windActive ? vol * 0.34 : 0;
      this.windBus.gain.setTargetAtTime(targetWind, now, 0.12);
    }

    const trackChanged = this.currentTrackIndex !== params.trackIndex;
    this.currentTrackIndex = params.trackIndex;

    if (params.musicActive && !this.isMusicRunning) {
      this.startChordLoop();
    } else if (!params.musicActive && this.isMusicRunning) {
      this.stopChordLoop();
    } else if (params.musicActive && trackChanged) {
      this.chordStep = 0;
      this.playNextChord();
    }
  }

  private startChordLoop(): void {
    this.stopChordLoop();
    this.isMusicRunning = true;
    this.playNextChord();
    this.chordTimer = window.setInterval(() => {
      if (this.isMusicRunning) {
        this.playNextChord();
      }
    }, 2600);
  }

  private stopChordLoop(): void {
    this.isMusicRunning = false;
    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
  }

  private playNextChord(): void {
    const ctx = this.ctx;
    const epFilter = this.epFilter;
    if (!ctx || !epFilter || ctx.state !== 'running') return;

    const progression =
      PROGRESSIONS[Math.abs(this.currentTrackIndex) % PROGRESSIONS.length];
    const chord = progression[this.chordStep % progression.length];
    this.chordStep = (this.chordStep + 1) % progression.length;

    const now = ctx.currentTime;
    const durationSec = 2.55;

    // Gentle root bass pulse
    const rootFreq = chord[0] / 2;
    const bassOsc = ctx.createOscillator();
    bassOsc.type = 'sine';
    bassOsc.frequency.setValueAtTime(rootFreq, now);
    const bassGain = ctx.createGain();
    bassGain.gain.setValueAtTime(0.0001, now);
    bassGain.gain.linearRampToValueAtTime(0.24, now + 0.14);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    bassOsc.connect(bassGain);
    bassGain.connect(epFilter);
    bassOsc.start(now);
    bassOsc.stop(now + durationSec + 0.05);

    // Warm electric-piano voicing
    chord.forEach((freq, idx) => {
      const startAt = now + idx * 0.025;
      const oscMain = ctx.createOscillator();
      oscMain.type = 'triangle';
      oscMain.frequency.setValueAtTime(freq, startAt);
      oscMain.detune.setValueAtTime(idx % 2 === 0 ? -3 : 3, startAt);

      const oscWarm = ctx.createOscillator();
      oscWarm.type = 'sine';
      oscWarm.frequency.setValueAtTime(freq, startAt);

      const voiceGain = ctx.createGain();
      const peak = 0.085 / Math.sqrt(chord.length);
      voiceGain.gain.setValueAtTime(0.0001, startAt);
      voiceGain.gain.linearRampToValueAtTime(peak, startAt + 0.09);
      voiceGain.gain.exponentialRampToValueAtTime(peak * 0.45, startAt + 1.2);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

      oscMain.connect(voiceGain);
      oscWarm.connect(voiceGain);
      voiceGain.connect(epFilter);

      oscMain.start(startAt);
      oscWarm.start(startAt);
      oscMain.stop(startAt + durationSec + 0.05);
      oscWarm.stop(startAt + durationSec + 0.05);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.stopChordLoop();

    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources = [];

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
