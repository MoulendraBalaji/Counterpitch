import { useCallback, useEffect, useRef, useState } from "react";

export interface RecordingResult {
  mimeType: string;
  audioBase64: string;
}

export interface UseRecorder {
  supported: boolean;
  recording: boolean;
  level: number;
  elapsedMs: number;
  error: string | null;
  start: (opts?: { maxMs?: number; onAutoStop?: () => void }) => Promise<void>;
  stop: () => Promise<RecordingResult>;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function createMeter(stream: MediaStream, onLevel: (level: number) => void): (() => void) | null {
  if (typeof AudioContext === "undefined") return null;
  try {
    const ctx = new AudioContext();
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    let smoothed = 0;
    let lastCssUpdate = 0;
    let lastCssValue = -1;
    let lastReactUpdate = 0;

    const sample = (): void => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) {
        const centred = (s - 128) / 128;
        sum += centred * centred;
      }
      const rms = Math.sqrt(sum / samples.length);
      smoothed = smoothed * 0.65 + Math.min(1, rms * 5) * 0.35;
      const now = performance.now();
      // Throttle root CSS var writes (~30 fps, delta >= 0.008) to avoid 60 Hz full-document style recalc.
      if (now - lastCssUpdate >= 33 && Math.abs(smoothed - lastCssValue) >= 0.008) {
        lastCssUpdate = now;
        lastCssValue = smoothed;
        document.documentElement.style.setProperty("--mic-level", smoothed.toFixed(3));
      }
      // Throttle React state updates; canvases/rings read --mic-level directly.
      if (now - lastReactUpdate > 90) {
        lastReactUpdate = now;
        onLevel(smoothed);
      }
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);

    return () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      void ctx.close();
      document.documentElement.style.setProperty("--mic-level", "0");
      onLevel(0);
    };
  } catch {
    return null;
  }
}

export function useRecorder(): UseRecorder {
  const supported = typeof window !== "undefined" && typeof MediaRecorder !== "undefined";
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stoppedRef = useRef<((value: RecordingResult) => void) | null>(null);
  const failedRef = useRef<((reason: Error) => void) | null>(null);
  const stopMeterRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cleanup = useCallback(() => {
    stopMeterRef.current?.();
    stopMeterRef.current = null;
    clearTimer();
    setRecording(false);
    setLevel(0);
    setElapsedMs(0);
    document.documentElement.style.setProperty("--mic-level", "0");
    document.documentElement.style.setProperty("--countdown", "1");
  }, [clearTimer]);

  const start = useCallback(async (opts?: { maxMs?: number; onAutoStop?: () => void }) => {
    if (!supported) {
      setError("Voice recording isn't supported in this browser. Type your answer instead.");
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onerror = () => {
        const fail = failedRef.current;
        failedRef.current = null;
        cleanup();
        setError("Recording failed. Please try again or type your answer.");
        fail?.(new Error("Recording failed."));
      };
      rec.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        cleanup();
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        const actualMime = (rec.mimeType || "audio/webm").split(";")[0] ?? "audio/webm";
        const resolve = stoppedRef.current;
        stoppedRef.current = null;
        blob.arrayBuffer()
          .then((buf) => {
            resolve?.({ mimeType: actualMime, audioBase64: arrayBufferToBase64(buf) });
          })
          .catch(() => {
            setError("Could not encode the recording.");
            failedRef.current?.(new Error("Could not encode the recording."));
            failedRef.current = null;
          });
      };
      recorderRef.current = rec;
      stopMeterRef.current = createMeter(stream, (v) => { setLevel(v); });
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setRecording(true);
      document.documentElement.style.setProperty("--countdown", "1");
      let lastSecond = -1;
      let lastCountdown = 1;
      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAtRef.current;
        const maxMs = opts?.maxMs;
        if (maxMs) {
          const nextCountdown = Math.max(0, 1 - elapsed / maxMs);
          if (Math.abs(nextCountdown - lastCountdown) >= 0.004) {
            lastCountdown = nextCountdown;
            document.documentElement.style.setProperty("--countdown", nextCountdown.toFixed(3));
          }
        }
        const second = Math.floor(elapsed / 1000);
        if (second !== lastSecond) {
          lastSecond = second;
          setElapsedMs(elapsed);
        }
        if (maxMs && elapsed >= maxMs && recorderRef.current?.state === "recording") {
          clearTimer();
          const auto = opts.onAutoStop;
          if (auto) auto();
          else recorderRef.current.stop();
        }
      }, 100);
      rec.start(250);
    } catch {
      setError("Microphone access was denied. You can type your answer instead.");
    }
  }, [supported, cleanup, clearTimer]);

  const stop = useCallback((): Promise<RecordingResult> => {
    return new Promise<RecordingResult>((resolve, reject) => {
      const rec = recorderRef.current;
      if (!rec || rec.state === "inactive") {
        reject(new Error("No active recording."));
        return;
      }
      stoppedRef.current = resolve;
      failedRef.current = reject;
      rec.stop();
    });
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      stopMeterRef.current?.();
      stopMeterRef.current = null;
    };
  }, [clearTimer]);

  return { supported, recording, level, elapsedMs, error, start, stop };
}
