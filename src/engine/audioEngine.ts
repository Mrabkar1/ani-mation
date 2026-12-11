import { AudioTrack } from '../types/animation';

/**
 * Audio Engine for Kinetix Animation Studio
 * Handles playhead scrubbing ticks, frame-synced audio track playback,
 * synthesized boiler/soundtrack pulses for procedural tracks, and speed/mute/volume controls.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private masterGain: GainNode | null = null;
  private htmlAudioMap = new Map<string, HTMLAudioElement>();
  private lastSynthCueFrame = -999;

  private initContext() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.35, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Scrubbing tick sound when user drags playhead
   */
  public playScrubTick(frame: number) {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.ctx || !this.masterGain) return;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      const freq = 420 + (frame % 12) * 25;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

      gain.gain.setValueAtTime(0.08, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.035);

      osc.connect(gain);
      gain.connect(this.masterGain);

      osc.start();
      osc.stop(this.ctx.currentTime + 0.04);
    } catch {
      // Ignore audio context errors if browser blocks autoplay
    }
  }

  /**
   * Playhead frame beat during playback
   */
  public playKeyframeHitSound() {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.ctx || !this.masterGain) return;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, this.ctx.currentTime + 0.08);

      gain.gain.setValueAtTime(0.12, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.08);

      osc.connect(gain);
      gain.connect(this.masterGain);

      osc.start();
      osc.stop(this.ctx.currentTime + 0.08);
    } catch {}
  }

  /**
   * Syncs active scene AudioTracks (both imported file audioSrc and synthesized cue tracks)
   * with the timeline playhead frame, fps, and playbackSpeed.
   */
  public syncPlaybackFrame(
    frame: number,
    fps: number,
    audioTracks: AudioTrack[],
    playbackSpeed = 1
  ) {
    if (this.isMuted || !audioTracks || audioTracks.length === 0) {
      this.pauseHtmlAudio();
      return;
    }

    const hasSolo = audioTracks.some((t) => t.solo && !t.muted);
    const activeTracks = audioTracks.filter((t) => !t.muted && (!hasSolo || t.solo));

    if (activeTracks.length === 0) {
      this.pauseHtmlAudio();
      return;
    }

    // 1. Sync any uploaded real <audio> file tracks
    const activeUrls = new Set<string>();
    for (const tr of activeTracks) {
      if (!tr.audioSrc) continue;
      activeUrls.add(tr.id);
      let el = this.htmlAudioMap.get(tr.id);
      if (!el || el.src !== tr.audioSrc) {
        el = new Audio(tr.audioSrc);
        el.preload = 'auto';
        this.htmlAudioMap.set(tr.id, el);
      }
      const localFrame = frame - tr.offsetFrame;
      if (localFrame >= 0 && localFrame <= tr.durationFrames) {
        const targetSec = localFrame / Math.max(1, fps);
        el.volume = Math.max(0, Math.min(1, tr.volume));
        el.playbackRate = Math.max(0.25, Math.min(2, playbackSpeed));
        if (Math.abs(el.currentTime - targetSec) > 0.25) {
          el.currentTime = targetSec;
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else if (!el.paused) {
        el.pause();
      }
    }
    this.htmlAudioMap.forEach((el, id) => {
      if (!activeUrls.has(id) && !el.paused) {
        el.pause();
      }
    });

    // 2. Synthesize subtle mechanical/musical cue pulse on 6-frame rhythm for waveform tracks without audioSrc
    const proceduralTracks = activeTracks.filter((t) => !t.audioSrc);
    if (proceduralTracks.length > 0 && Math.abs(frame - this.lastSynthCueFrame) >= 6) {
      this.lastSynthCueFrame = frame;
      try {
        this.initContext();
        if (!this.ctx || !this.masterGain) return;
        for (const tr of proceduralTracks) {
          const localFrame = frame - tr.offsetFrame;
          if (localFrame < 0 || localFrame >= tr.durationFrames) continue;
          const peak = tr.waveforms[localFrame] ?? 0.3;
          if (peak < 0.2) continue;

          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          const isWhistle = /whistle|score|music|theme/i.test(tr.name);
          osc.type = isWhistle ? 'sine' : 'triangle';
          const baseFreq = isWhistle ? 520 + peak * 240 : 110 + peak * 90;
          osc.frequency.setValueAtTime(baseFreq * Math.max(0.5, Math.min(1.8, playbackSpeed)), this.ctx.currentTime);

          const amp = Math.max(0.01, Math.min(0.14, tr.volume * peak * 0.1));
          gain.gain.setValueAtTime(amp, this.ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + (isWhistle ? 0.14 : 0.09));

          osc.connect(gain);
          gain.connect(this.masterGain);
          osc.start();
          osc.stop(this.ctx.currentTime + (isWhistle ? 0.15 : 0.1));
        }
      } catch {
        // Ignore browser autoplay restrictions
      }
    }
  }

  public pauseHtmlAudio() {
    this.htmlAudioMap.forEach((el) => {
      if (!el.paused) el.pause();
    });
    this.lastSynthCueFrame = -999;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) this.pauseHtmlAudio();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 0.35, this.ctx.currentTime);
    }
  }

  public setMasterVolume(val: number) {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, val)), this.ctx.currentTime);
    }
  }
}

export const audioEngine = new AudioEngine();
