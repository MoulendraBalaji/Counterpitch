import { useEffect, useRef, useState, type ReactElement } from "react";
import { decodeAudioEnvelope, sampleEnvelopeAtTime, type AudioEnvelope } from "../utils/audioEnvelope";

export interface RebuttalAudioPlayerProps {
  audioBase64: string;
  mime: string;
  label?: string;
  autoPlay?: boolean;
  /** Emits whether audio is actively playing and the decoded volume envelope level (0..1). */
  onSpeakingChange?: (speaking: boolean, level: number) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
}

/** Voice audio player with safe base64 decoding, envelope extraction (copy only), scrub bar, replay, and speed toggle. */
export function RebuttalAudioPlayer({
  audioBase64,
  mime,
  label = "Hear the rebuttal",
  autoPlay = false,
  onSpeakingChange,
}: RebuttalAudioPlayerProps): ReactElement {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const envelopeRef = useRef<AudioEnvelope | null>(null);
  const rafRef = useRef(0);
  const onSpeakingRef = useRef(onSpeakingChange);
  onSpeakingRef.current = onSpeakingChange;

  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<1 | 1.25>(1);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: mime });
      const objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
      setError(null);
      setAutoplayBlocked(false);
      setCurrent(0);
      setPlaying(false);
      envelopeRef.current = null;

      void decodeAudioEnvelope(audioBase64).then((env) => {
        if (!cancelled) envelopeRef.current = env;
      });

      return () => {
        cancelled = true;
        cancelAnimationFrame(rafRef.current);
        onSpeakingRef.current?.(false, 0);
        URL.revokeObjectURL(objectUrl);
      };
    } catch {
      setError("Could not decode audio reply.");
      return undefined;
    }
  }, [audioBase64, mime]);

  useEffect(() => {
    if (!playing) {
      cancelAnimationFrame(rafRef.current);
      onSpeakingRef.current?.(false, 0);
      return;
    }
    const tick = (): void => {
      const el = audioRef.current;
      const lvl = el ? sampleEnvelopeAtTime(envelopeRef.current, el.currentTime) : 0;
      onSpeakingRef.current?.(true, lvl);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [playing]);

  useEffect(() => {
    if (!autoPlay || !url) return;
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = rate;
    void el.play().catch(() => {
      setAutoplayBlocked(true);
    });
  }, [autoPlay, url, rate]);

  const togglePlay = (): void => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      setAutoplayBlocked(false);
      void el.play().catch(() => {
        setError("Playback blocked. Tap play again to listen.");
      });
    } else {
      el.pause();
    }
  };

  const replay = (): void => {
    const el = audioRef.current;
    if (!el) return;
    setAutoplayBlocked(false);
    el.currentTime = 0;
    void el.play().catch(() => {
      setError("Playback blocked. Tap play again to listen.");
    });
  };

  const toggleRate = (): void => {
    const next: 1 | 1.25 = rate === 1 ? 1.25 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  if (error) {
    return <p className="alert" role="alert">{error}</p>;
  }
  if (!url) {
    return <p className="status">Preparing audio…</p>;
  }

  const subject = label.replace(/^hear\s+/i, "");

  return (
    <div className="rebuttal-audio" aria-label={label}>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(ev) => { setDuration(ev.currentTarget.duration); }}
        onTimeUpdate={(ev) => { setCurrent(ev.currentTarget.currentTime); }}
        onPlay={() => { setPlaying(true); setAutoplayBlocked(false); }}
        onPause={() => { setPlaying(false); }}
        onEnded={() => { setPlaying(false); }}
        onError={() => { setError("Audio playback failed."); }}
      />
      <div className="rebuttal-audio-head">
        <span className="field-label" style={{ margin: 0 }}>{label}</span>
        <span className="rebuttal-audio-time">{formatTime(current)} / {formatTime(duration)}</span>
      </div>
      <div className="rebuttal-audio-controls">
        <button
          type="button"
          className="audio-ctrl-btn"
          aria-label={playing ? `Pause ${subject}` : `Play ${subject}`}
          onClick={togglePlay}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          className="audio-scrub"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.1}
          value={Math.min(current, duration > 0 ? duration : 1)}
          aria-label={`Seek ${subject}`}
          onChange={(ev) => {
            const val = Number(ev.target.value);
            setCurrent(val);
            if (audioRef.current) audioRef.current.currentTime = val;
          }}
        />
        <button type="button" className="audio-ctrl-btn audio-ctrl-btn--ghost" aria-label={`Replay ${subject}`} onClick={replay}>
          ↺
        </button>
        <button type="button" className="audio-ctrl-btn audio-ctrl-btn--ghost" aria-label={`Playback speed ${String(rate)}x`} onClick={toggleRate}>
          {rate}×
        </button>
      </div>
      {autoplayBlocked ? (
        <p className="status" role="status" style={{ marginTop: 6 }}>
          Tap Play to hear the question aloud.
        </p>
      ) : null}
    </div>
  );
}
