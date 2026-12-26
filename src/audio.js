// Procedural Web Audio Synthesizer: Engines, Quadcopter Rotors, EMS/Fire Sirens, Horns & Tire Screech.
// Zero external audio files — unlocks cleanly on the first user gesture.

export function createAudioEngine() {
  let ctx = null;
  let master = null;
  let muted = false;
  let unlocked = false;

  // Persistent synth nodes
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;

  let sirenOsc = null;
  let sirenGain = null;

  let hornOsc1 = null;
  let hornOsc2 = null;
  let hornGain = null;

  let screechNoise = null;
  let screechFilter = null;
  let screechGain = null;

  let sirenPhase = 0;

  function unlock() {
    if (unlocked) {
      if (ctx?.state === "suspended") ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.34;
      master.connect(ctx.destination);

      // Engine / Rotor dual oscillator + lowpass filter
      engineOsc1 = ctx.createOscillator();
      engineOsc2 = ctx.createOscillator();
      engineFilter = ctx.createBiquadFilter();
      engineGain = ctx.createGain();

      engineOsc1.type = "sawtooth";
      engineOsc2.type = "triangle";
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 340;
      engineGain.gain.value = 0.0;

      engineOsc1.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc1.start();
      engineOsc2.start();

      // Siren oscillator
      sirenOsc = ctx.createOscillator();
      sirenOsc.type = "sawtooth";
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = "bandpass";
      sirenFilter.frequency.value = 950;
      sirenFilter.Q.value = 1.6;
      sirenGain = ctx.createGain();
      sirenGain.gain.value = 0;
      sirenOsc.connect(sirenFilter);
      sirenFilter.connect(sirenGain);
      sirenGain.connect(master);
      sirenOsc.start();

      // Dual-tone horn / air horn
      hornOsc1 = ctx.createOscillator();
      hornOsc2 = ctx.createOscillator();
      hornOsc1.type = "sawtooth";
      hornOsc2.type = "sawtooth";
      const hornFilter = ctx.createBiquadFilter();
      hornFilter.type = "lowpass";
      hornFilter.frequency.value = 1200;
      hornGain = ctx.createGain();
      hornGain.gain.value = 0;
      hornOsc1.connect(hornFilter);
      hornOsc2.connect(hornFilter);
      hornFilter.connect(hornGain);
      hornGain.connect(master);
      hornOsc1.start();
      hornOsc2.start();

      // Tire screech noise buffer
      const bufLen = ctx.sampleRate * 1.5;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
      screechNoise = ctx.createBufferSource();
      screechNoise.buffer = noiseBuf;
      screechNoise.loop = true;
      screechFilter = ctx.createBiquadFilter();
      screechFilter.type = "bandpass";
      screechFilter.frequency.value = 1650;
      screechFilter.Q.value = 6;
      screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      screechNoise.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechNoise.start();

      unlocked = true;
    } catch {
      // Audio unavailable (e.g. headless browser)
    }
  }

  function playBump(intensity) {
    if (!unlocked || !ctx || muted || intensity < 6) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    const vol = Math.min(0.45, intensity * 0.015);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  function update(dt, spec, state, hornActive) {
    if (!unlocked || !ctx) return;
    const now = ctx.currentTime;

    if (spec.category === "drone") {
      // High-frequency quadcopter 4-rotor hum/whine
      const t = state.thrustNorm ?? 0.35;
      const baseHz = 145 + t * 230 + (state.speedMph || 0) * 1.2;
      engineOsc1.frequency.setTargetAtTime(baseHz, now, 0.04);
      engineOsc2.frequency.setTargetAtTime(baseHz * 2.02, now, 0.04);
      engineFilter.frequency.setTargetAtTime(520 + t * 1400, now, 0.05);
      engineGain.gain.setTargetAtTime(state.onGround && t < 0.25 ? 0.04 : 0.14 + t * 0.14, now, 0.05);
      sirenGain.gain.setTargetAtTime(0, now, 0.05);
      hornGain.gain.setTargetAtTime(0, now, 0.05);
      screechGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Wheeled vehicle engine profile
    const rpm = state.rpmNorm ?? 0.15;
    let baseFreq = 58;
    let ratio = 1.5;
    let cutoff = 380;
    if (spec.audioProfile === "firetruck" || spec.audioProfile === "truck") {
      baseFreq = 36;
      ratio = 1.98;
      cutoff = 260;
    } else if (spec.audioProfile === "van" || spec.audioProfile === "suv") {
      baseFreq = 46;
      ratio = 1.5;
      cutoff = 310;
    }
    const freq = baseFreq + rpm * baseFreq * 2.5;
    engineOsc1.frequency.setTargetAtTime(freq, now, 0.04);
    engineOsc2.frequency.setTargetAtTime(freq * ratio, now, 0.04);
    engineFilter.frequency.setTargetAtTime(cutoff + rpm * 680, now, 0.05);
    engineGain.gain.setTargetAtTime(0.12 + rpm * 0.16, now, 0.05);

    // Siren wail / yelp for Ambulance & Fire Truck
    if (spec.hasSiren && state.sirenOn) {
      const cycleRate = spec.sirenStyle === "fire" ? 0.35 : 0.65;
      sirenPhase += dt * cycleRate * Math.PI * 2;
      const sweep = 0.5 - 0.5 * Math.cos(sirenPhase);
      const lowHz = spec.sirenStyle === "fire" ? 540 : 650;
      const highHz = spec.sirenStyle === "fire" ? 1180 : 1420;
      sirenOsc.frequency.setTargetAtTime(lowHz + sweep * (highHz - lowHz), now, 0.02);
      sirenGain.gain.setTargetAtTime(0.22, now, 0.04);
    } else {
      sirenGain.gain.setTargetAtTime(0, now, 0.05);
    }

    // Horn / Deep Fire Air Horn
    if (hornActive) {
      const isHeavy = spec.audioProfile === "firetruck" || spec.audioProfile === "truck";
      hornOsc1.frequency.setTargetAtTime(isHeavy ? 185 : 370, now, 0.015);
      hornOsc2.frequency.setTargetAtTime(isHeavy ? 233 : 466, now, 0.015);
      hornGain.gain.setTargetAtTime(0.24, now, 0.02);
    } else {
      hornGain.gain.setTargetAtTime(0, now, 0.04);
    }

    // Tire screech proportional to real heavy peel-out, lateral drift slip, or brake lockup
    const slip = Math.max(state.peelOut || 0, state.lateralSlip || 0, state.wheelLock ? 0.78 : 0);
    const screechVol = slip > 0.34 ? Math.min(0.2, (slip - 0.32) * 0.28) : 0;
    screechFilter.frequency.setTargetAtTime(1350 + slip * 700, now, 0.04);
    screechGain.gain.setTargetAtTime(screechVol, now, 0.04);
  }

  function playChime(isComplete = false) {
    if (!ctx || muted || !master) return;
    const now = ctx.currentTime;
    const notes = isComplete ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      const t0 = now + idx * 0.09;
      osc.frequency.setValueAtTime(hz, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + (isComplete ? 0.42 : 0.25));
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });
  }

  function setMuted(next) {
    muted = Boolean(next);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.34, ctx.currentTime, 0.03);
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  return {
    unlock,
    update,
    playBump,
    playChime,
    toggleMute,
    isMuted: () => muted,
  };
}
