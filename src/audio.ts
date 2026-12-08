type Cue = 'fire' | 'hit' | 'damage' | 'jump' | 'pickup';
export class BattleAudio {
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  unlock(): void {
    try {
      const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      if (!this.context) {
        this.context = new Ctor();
        this.noise = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * 0.13), this.context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      void this.context.resume().catch(() => {});
    } catch { /* Never block a match for audio. */ }
  }
  play(cue: Cue): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || document.hidden) return;
    try {
      const now = ctx.currentTime, duration = cue === 'damage' ? 0.16 : 0.09;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(cue === 'fire' ? 0.16 : 0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      gain.connect(ctx.destination);
      if (cue === 'fire' && this.noise) {
        const src = ctx.createBufferSource(); src.buffer = this.noise;
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 1800;
        src.connect(filter).connect(gain);
        src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); };
        src.start(now); src.stop(now + duration);
      } else {
        const osc = ctx.createOscillator(); osc.type = cue === 'damage' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(cue === 'damage' ? 155 : cue === 'pickup' ? 520 : cue === 'hit' ? 750 : 180, now);
        osc.frequency.exponentialRampToValueAtTime(cue === 'damage' ? 65 : cue === 'pickup' ? 1450 : cue === 'hit' ? 1080 : 340, now + duration);
        osc.connect(gain); osc.onended = () => { osc.disconnect(); gain.disconnect(); };
        osc.start(now); osc.stop(now + duration);
      }
    } catch { /* Sound is optional on restricted browsers. */ }
  }
}
