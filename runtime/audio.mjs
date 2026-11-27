// WebAudio로 합성하는 보이스 비프·효과음. 오디오 파일이 없어도 동작한다.

let context = null;
let master = null;
let volumes = { master: 0.8, sfx: 0.8 };

function ensure() {
  if (!context) {
    const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AudioContextClass) return null;
    context = new AudioContextClass();
    master = context.createGain();
    master.connect(context.destination);
  }
  if (context.state === "suspended") void context.resume();
  master.gain.value = volumes.master * volumes.sfx;
  return context;
}

export function setVolumes(next) {
  volumes = { ...volumes, ...next };
  if (master) master.gain.value = volumes.master * volumes.sfx;
}

export function unlockAudio() {
  ensure();
}

function tone({ frequency, type = "sine", start = 0, duration = 0.12, gain = 0.12, slideTo = null }) {
  const audio = ensure();
  if (!audio) return;
  const now = audio.currentTime + start;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
  envelope.gain.setValueAtTime(0.0001, now);
  envelope.gain.exponentialRampToValueAtTime(gain, now + 0.008);
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  oscillator.connect(envelope).connect(master);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
}

function noise({ start = 0, duration = 0.05, gain = 0.06, highpass = 1800 }) {
  const audio = ensure();
  if (!audio) return;
  const now = audio.currentTime + start;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < channel.length; index += 1) channel[index] = (Math.random() * 2 - 1) * (1 - index / channel.length);
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const envelope = audio.createGain();
  filter.type = "highpass";
  filter.frequency.value = highpass;
  envelope.gain.value = gain;
  source.buffer = buffer;
  source.connect(filter).connect(envelope).connect(master);
  source.start(now);
}

// 캐릭터 대사 한 글자마다 짧은 비프(2글자에 한 번).
export function voiceBlip(profile, glyph, index) {
  if (!profile || index % 2 === 1 || /\s/.test(glyph)) return;
  const variation = ((glyph.codePointAt(0) % 7) - 3) * (profile.pitchVariation ?? 4);
  tone({ frequency: profile.frequency + variation, type: profile.type ?? "square", duration: (profile.durationMs ?? 34) / 1000, gain: profile.gain ?? 0.05 });
}

export function typeClick(index) {
  if (index % 2 === 0) noise({ duration: 0.025, gain: 0.025, highpass: 2600 });
}

export const cues = {
  card() {
    noise({ duration: 0.25, gain: 0.05, highpass: 900 });
    tone({ frequency: 880, start: 1.2, duration: 0.25, gain: 0.08 });
    tone({ frequency: 1320, start: 1.32, duration: 0.3, gain: 0.06 });
  },
  clink() {
    tone({ frequency: 2093, duration: 0.5, gain: 0.07 });
    tone({ frequency: 2637, start: 0.03, duration: 0.45, gain: 0.05 });
  },
  touch() {
    tone({ frequency: 660, duration: 0.09, gain: 0.07, slideTo: 990 });
  },
  denied() {
    tone({ frequency: 330, duration: 0.14, gain: 0.07, type: "triangle", slideTo: 220 });
  },
  objection() {
    [0, 0.7, 1.4].forEach((start) => noise({ start, duration: 0.08, gain: 0.12, highpass: 400 }));
  },
  sustained() {
    [523, 659, 784, 1047].forEach((frequency, index) => tone({ frequency, start: 2.1 + index * 0.08, duration: 0.35, gain: 0.08, type: "triangle" }));
  },
  overruled() {
    tone({ frequency: 196, start: 2.1, duration: 0.7, gain: 0.12, type: "sawtooth", slideTo: 98 });
  },
  unlock() {
    [1047, 1319, 1568, 2093].forEach((frequency, index) => tone({ frequency, start: index * 0.07, duration: 0.25, gain: 0.05 }));
  },
};
