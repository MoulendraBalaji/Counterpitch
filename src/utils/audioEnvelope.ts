export interface AudioEnvelope {
  samples: Float32Array;
  samplesPerSec: number;
  durationSec: number;
}

const DEFAULT_SAMPLES_PER_SEC = 30;

/**
 * Decode a COPY of base64 audio bytes into a normalized RMS volume envelope (0..1)
 * indexed by audio currentTime. Never connects or reroutes the <audio> element.
 */
export async function decodeAudioEnvelope(
  audioBase64: string,
  samplesPerSec = DEFAULT_SAMPLES_PER_SEC,
): Promise<AudioEnvelope | null> {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    const binary = atob(audioBase64);
    const copy = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      copy[i] = binary.charCodeAt(i);
    }

    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(copy.buffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const totalSamples = Math.max(1, Math.ceil(audioBuffer.duration * samplesPerSec));
    const blockSize = Math.max(1, Math.floor(channelData.length / totalSamples));
    const rms = new Float32Array(totalSamples);
    let peak = 0;

    for (let i = 0; i < totalSamples; i += 1) {
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      let sum = 0;
      const len = Math.max(1, end - start);
      for (let j = start; j < end; j += 1) {
        const v = channelData[j] ?? 0;
        sum += v * v;
      }
      const val = Math.sqrt(sum / len);
      rms[i] = val;
      if (val > peak) peak = val;
    }

    if (peak > 0.0001) {
      for (let i = 0; i < rms.length; i += 1) {
        rms[i] = Math.min(1, (rms[i] ?? 0) / peak);
      }
    }

    return {
      samples: rms,
      samplesPerSec,
      durationSec: audioBuffer.duration,
    };
  } catch {
    return null;
  } finally {
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  }
}

export function sampleEnvelopeAtTime(envelope: AudioEnvelope | null, currentTimeSec: number): number {
  if (!envelope || envelope.samples.length === 0 || !Number.isFinite(currentTimeSec) || currentTimeSec < 0) {
    return 0;
  }
  const idx = Math.min(
    envelope.samples.length - 1,
    Math.floor(currentTimeSec * envelope.samplesPerSec),
  );
  return envelope.samples[idx] ?? 0;
}
