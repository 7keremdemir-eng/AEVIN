import { useSettings } from '../state/settings';

export type SoundName =
  | 'dice'
  | 'checker'
  | 'hit'
  | 'off'
  | 'slide'
  | 'turn'
  | 'tick'
  | 'message'
  | 'join'
  | 'double'
  | 'win'
  | 'lose'
  | 'throw'
  | 'splat'
  | 'crack'
  | 'slap'
  | 'chime'
  | 'glass'
  | 'cluck'
  | 'bloop'
  | 'smooch';

/**
 * Bütün sesler anında sentezlenir: tahtaya düşen zar, ahşaba konan pul, çay
 * bardağına vuran kaşık… Ses dosyası inmez, her vuruş birazcık farklı duyulur.
 */
class SoundEngine {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** Tarayıcılar sesi ancak kullanıcı dokununca açar. */
  unlock = (): void => {
    if (!this.context) {
      const Context = window.AudioContext;
      if (!Context) return;
      this.context = new Context();
      const squash = this.context.createDynamicsCompressor();
      squash.threshold.value = -14;
      squash.ratio.value = 5;
      this.out = this.context.createGain();
      this.out.connect(squash).connect(this.context.destination);
      const length = this.context.sampleRate;
      this.noise = this.context.createBuffer(1, length, length);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.context.state === 'suspended') void this.context.resume();
  };

  play(name: SoundName, strength = 1): void {
    const { sound, volume } = useSettings.getState();
    if (!sound || !this.context || this.context.state !== 'running' || !this.out) return;
    this.out.gain.value = volume;
    const vary = 0.92 + Math.random() * 0.16;
    switch (name) {
      case 'dice': {
        const power = Math.min(1, strength / 9);
        this.burst(0, 0.03, 0.34 * power + 0.03, 2600 * vary, 1.1);
        this.tone(0, 1180 * vary, 0.045, 0.16 * power, 'triangle');
        this.tone(0, 240 * vary, 0.07, 0.3 * power, 'sine', 170);
        break;
      }
      case 'checker':
        this.wood(0, 0.55 * strength, vary);
        break;
      case 'hit':
        this.wood(0, 0.85, vary * 1.12);
        this.wood(0.045, 0.45, vary * 0.86);
        break;
      case 'off':
        this.wood(0, 0.5, vary * 1.35);
        this.wood(0.055, 0.26, vary * 1.5);
        break;
      case 'slide':
        this.burst(0, 0.12, 0.05, 900, 0.7);
        break;
      case 'turn':
        this.spoon(0, 0.12);
        this.spoon(0.13, 0.08);
        break;
      case 'tick':
        this.tone(0, 1500, 0.03, 0.09, 'square');
        break;
      case 'message':
        this.tone(0, 620, 0.09, 0.1, 'sine', 980);
        break;
      case 'join':
        this.tone(0, 520, 0.12, 0.12, 'triangle');
        this.tone(0.1, 780, 0.18, 0.12, 'triangle');
        break;
      case 'double':
        this.wood(0, 0.7, 0.8);
        this.tone(0.06, 330, 0.3, 0.14, 'triangle');
        this.tone(0.16, 440, 0.35, 0.14, 'triangle');
        break;
      case 'win':
        // Hicaz makamında kısa bir taksim
        [0, 1, 4, 5, 7, 8, 7, 12].forEach((step, i) => {
          this.pluck(i * 0.11, 294 * 2 ** (step / 12), i === 7 ? 0.9 : 0.35);
        });
        break;
      case 'lose':
        [7, 5, 4, 1, 0].forEach((step, i) => {
          this.pluck(i * 0.17, 220 * 2 ** (step / 12), i === 4 ? 0.9 : 0.4);
        });
        break;
      case 'throw':
        this.sweep(0, 0.32, 0.12, 500, 1900);
        break;
      case 'splat':
        this.sweep(0, 0.22, 0.5, 1500, 220);
        this.tone(0, 160, 0.14, 0.35, 'sine', 60);
        break;
      case 'crack':
        for (const at of [0, 0.02, 0.055]) this.burst(at, 0.012, 0.35, 3800 * vary, 2);
        this.sweep(0.08, 0.25, 0.3, 900, 260);
        break;
      case 'slap':
        this.burst(0, 0.07, 0.75, 1100, 0.6);
        this.tone(0, 190, 0.09, 0.4, 'sine', 90);
        break;
      case 'chime':
        [0, 4, 7, 12].forEach((step, i) => {
          this.tone(i * 0.07, 784 * 2 ** (step / 12), 0.5, 0.07, 'sine');
        });
        break;
      case 'glass':
        for (let i = 0; i < 7; i++)
          this.tone(i * 0.035 * vary, 2600 + Math.random() * 3200, 0.16, 0.05, 'sine');
        break;
      case 'cluck':
        for (const [at, from, to] of [
          [0, 520, 760],
          [0.13, 500, 700],
          [0.27, 560, 1180],
        ] as const)
          this.tone(at, from, at > 0.2 ? 0.24 : 0.08, 0.13, 'sawtooth', to);
        break;
      case 'bloop':
        this.tone(0, 260, 0.2, 0.2, 'sine', 170);
        this.tone(0.24, 230, 0.24, 0.2, 'sine', 140);
        break;
      case 'smooch':
        this.sweep(0, 0.09, 0.22, 900, 3600);
        this.tone(0.07, 1500, 0.06, 0.12, 'sine', 700);
        break;
    }
  }

  private wood(at: number, gain: number, pitch: number): void {
    this.burst(at, 0.014, gain * 0.5, 2100 * pitch, 0.9);
    this.tone(at, 410 * pitch, 0.07, gain * 0.55, 'sine', 330 * pitch);
    this.tone(at, 985 * pitch, 0.045, gain * 0.22, 'triangle');
    this.tone(at, 150 * pitch, 0.09, gain * 0.35, 'sine');
  }

  private spoon(at: number, gain: number): void {
    this.tone(at, 2217, 0.7, gain, 'sine');
    this.tone(at, 4790, 0.4, gain * 0.5, 'sine');
    this.tone(at, 7560, 0.2, gain * 0.25, 'sine');
  }

  private pluck(at: number, frequency: number, length: number): void {
    this.tone(at, frequency, length, 0.2, 'triangle');
    this.tone(at, frequency * 2.005, length * 0.5, 0.07, 'sawtooth');
    this.burst(at, 0.008, 0.08, 3000, 1);
  }

  private envelope(at: number, length: number, gain: number): GainNode {
    const node = this.context!.createGain();
    const start = this.context!.currentTime + at;
    node.gain.setValueAtTime(0.0001, start);
    node.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.003);
    node.gain.exponentialRampToValueAtTime(0.0001, start + length);
    node.connect(this.out!);
    return node;
  }

  private tone(
    at: number,
    from: number,
    length: number,
    gain: number,
    type: OscillatorType,
    to = from,
  ): void {
    const oscillator = this.context!.createOscillator();
    const start = this.context!.currentTime + at;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
    oscillator.connect(this.envelope(at, length, gain));
    oscillator.start(start);
    oscillator.stop(start + length + 0.02);
  }

  private burst(at: number, length: number, gain: number, frequency: number, q: number): void {
    this.filtered(at, length, gain, (filter) => {
      filter.frequency.value = frequency;
      filter.Q.value = q;
    });
  }

  private sweep(at: number, length: number, gain: number, from: number, to: number): void {
    this.filtered(at, length, gain, (filter, start) => {
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(from, start);
      filter.frequency.exponentialRampToValueAtTime(to, start + length);
    });
  }

  private filtered(
    at: number,
    length: number,
    gain: number,
    shape: (filter: BiquadFilterNode, start: number) => void,
  ): void {
    const source = this.context!.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context!.createBiquadFilter();
    filter.type = 'bandpass';
    const start = this.context!.currentTime + at;
    shape(filter, start);
    source.connect(filter).connect(this.envelope(at, length, gain));
    source.start(start, Math.random() * 0.8);
    source.stop(start + length + 0.02);
  }
}

export const sound = new SoundEngine();

export function buzz(pattern: number | number[]): void {
  if (useSettings.getState().haptics) navigator.vibrate?.(pattern);
}

/** Zar adını Türkçe seslendirir ("Şeş beş!"). */
export function announce(text: string): void {
  const { sound: on, voice, volume } = useSettings.getState();
  if (!on || !voice || !('speechSynthesis' in window)) return;
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = 'tr-TR';
  speech.volume = volume;
  speech.rate = 1.1;
  const turkish = speechSynthesis.getVoices().find((v) => v.lang.startsWith('tr'));
  if (turkish) speech.voice = turkish;
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
}
