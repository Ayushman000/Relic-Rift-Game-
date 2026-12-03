// Lightweight Web Audio API sound synthesizer — zero external audio dependencies

class RiftAudio {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playShoot(isCrit: boolean) {
    if (isCrit) {
      this.tone(720, 280, 0.085, 'triangle', 0.08);
      this.tone(1140, 560, 0.05, 'sine', 0.05);
    } else {
      this.tone(520, 210, 0.06, 'triangle', 0.055);
    }
  }

  public playHit(killed: boolean) {
    if (killed) {
      this.tone(240, 75, 0.13, 'sawtooth', 0.075);
      this.tone(420, 180, 0.08, 'triangle', 0.045, 0.02);
    } else {
      this.tone(310, 150, 0.045, 'square', 0.03);
    }
  }

  public playDash(voidPhased = false) {
    if (voidPhased) {
      this.tone(180, 780, 0.16, 'sine', 0.08);
      this.tone(440, 160, 0.14, 'triangle', 0.05, 0.04);
    } else {
      this.tone(220, 620, 0.12, 'sine', 0.065);
    }
  }

  public playPlayerDamage() {
    this.tone(160, 55, 0.22, 'sawtooth', 0.12);
    this.tone(110, 48, 0.18, 'square', 0.07, 0.03);
  }

  public playShardPickup() {
    this.tone(880, 1320, 0.07, 'sine', 0.05);
  }

  public playRelicDrop(highTier: boolean) {
    if (highTier) {
      this.tone(523.25, 523.25, 0.14, 'triangle', 0.09, 0);
      this.tone(659.25, 659.25, 0.14, 'triangle', 0.09, 0.08);
      this.tone(783.99, 783.99, 0.16, 'triangle', 0.09, 0.16);
      this.tone(1046.5, 1180, 0.26, 'sine', 0.11, 0.24);
    } else {
      this.tone(587.33, 880, 0.16, 'triangle', 0.07);
    }
  }

  public playExtractSuccess() {
    this.tone(440, 440, 0.12, 'triangle', 0.09, 0);
    this.tone(554.37, 554.37, 0.12, 'triangle', 0.09, 0.09);
    this.tone(659.25, 659.25, 0.14, 'triangle', 0.09, 0.18);
    this.tone(880, 1020, 0.32, 'sine', 0.11, 0.27);
  }

  public playLevelVictory() {
    this.tone(523.25, 523.25, 0.11, 'square', 0.06, 0);
    this.tone(659.25, 659.25, 0.11, 'square', 0.06, 0.09);
    this.tone(783.99, 783.99, 0.12, 'triangle', 0.085, 0.18);
    this.tone(1046.5, 1174.66, 0.28, 'sine', 0.11, 0.28);
    this.tone(1318.51, 1567.98, 0.34, 'triangle', 0.075, 0.36);
  }

  public playBossSpawn() {
    this.tone(130, 65, 0.36, 'sawtooth', 0.12, 0);
    this.tone(195, 98, 0.32, 'triangle', 0.09, 0.15);
    this.tone(92, 46, 0.45, 'sawtooth', 0.12, 0.3);
  }

  public playNovaBlast() {
    this.tone(460, 110, 0.22, 'sawtooth', 0.08);
    this.tone(820, 260, 0.16, 'sine', 0.06, 0.03);
  }

  public playChestOpen() {
    this.tone(520, 780, 0.12, 'triangle', 0.09, 0);
    this.tone(780, 1170, 0.22, 'sine', 0.1, 0.1);
  }

  public playAnomalySelect() {
    this.tone(360, 720, 0.18, 'sine', 0.08, 0);
    this.tone(540, 810, 0.18, 'triangle', 0.06, 0.08);
  }

  public playForge(outcome: 'upgraded' | 'corrupted' | 'shattered' = 'upgraded') {
    if (outcome === 'shattered') {
      this.tone(420, 90, 0.26, 'sawtooth', 0.11, 0);
      this.tone(240, 55, 0.32, 'square', 0.09, 0.08);
      return;
    }
    if (outcome === 'corrupted') {
      this.tone(220, 620, 0.22, 'sawtooth', 0.09, 0);
      this.tone(311.13, 622.25, 0.28, 'triangle', 0.09, 0.14);
      this.tone(466.16, 932.33, 0.36, 'sine', 0.1, 0.26);
      return;
    }
    this.tone(329.63, 440, 0.15, 'sawtooth', 0.07, 0);
    this.tone(493.88, 659.25, 0.18, 'triangle', 0.08, 0.12);
    this.tone(783.99, 1046.5, 0.28, 'sine', 0.09, 0.24);
  }

  public playSpecialMove(
    moveId: 'plasmaPulse' | 'arcTempest' | 'infernoBarrage' | 'chronoAegis' | 'riftSupernova'
  ) {
    switch (moveId) {
      case 'plasmaPulse':
        this.tone(260, 740, 0.16, 'sine', 0.1, 0);
        this.tone(540, 140, 0.24, 'triangle', 0.09, 0.04);
        break;
      case 'arcTempest':
        this.tone(1280, 320, 0.12, 'sawtooth', 0.09, 0);
        this.tone(960, 220, 0.14, 'square', 0.07, 0.06);
        this.tone(1420, 420, 0.14, 'sawtooth', 0.08, 0.12);
        break;
      case 'infernoBarrage':
        this.tone(340, 120, 0.22, 'sawtooth', 0.1, 0);
        this.tone(620, 220, 0.18, 'triangle', 0.08, 0.05);
        this.tone(480, 150, 0.2, 'sawtooth', 0.08, 0.1);
        break;
      case 'chronoAegis':
        this.tone(392, 587.33, 0.22, 'sine', 0.09, 0);
        this.tone(587.33, 880, 0.28, 'triangle', 0.09, 0.09);
        this.tone(1174.66, 783.99, 0.34, 'sine', 0.07, 0.18);
        break;
      case 'riftSupernova':
        this.tone(420, 90, 0.22, 'sine', 0.1, 0);
        this.tone(140, 48, 0.42, 'sawtooth', 0.13, 0.14);
        this.tone(880, 160, 0.36, 'triangle', 0.09, 0.16);
        break;
    }
  }
}

export const riftAudio = new RiftAudio();
