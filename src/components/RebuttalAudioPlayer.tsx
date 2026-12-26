import { useEffect, useRef, useState, type ReactElement } from "react";

export interface RebuttalAudioPlayerProps {
  audioBase64: string;
  mime: string;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
}

/** Voice rebuttal audio player with safe base64 decoding, scrub bar, replay, and speed toggle. */
export function RebuttalAudioPlayer({ audioBase64, mime }: RebuttalAudioPlayerProps): ReactElement {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<1 | 1.25>(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: mime });
      const objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
      setError(null);
      setCurrent(0);
      setPlaying(false);
      return () => { URL.revokeObjectURL(objectUrl); };
    } catch {
      setError("Could not decode audio reply.");
      return undefined;
    }
  }, [audioBase64, mime]);

  const togglePlay = (): void => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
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

  return (
    <div className="rebuttal-audio" aria-label="Rebuttal audio player">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(ev) => { setDuration(ev.currentTarget.duration); }}
        onTimeUpdate={(ev) => { setCurrent(ev.currentTarget.currentTime); }}
        onPlay={() => { setPlaying(true); }}
        onPause={() => { setPlaying(false); }}
        onEnded={() => { setPlaying(false); }}
        onError={() => { setError("Audio playback failed."); }}
      />
      <div className="rebuttal-audio-head">
        <span className="field-label" style={{ margin: 0 }}>Hear the rebuttal</span>
        <span className="rebuttal-audio-time">{formatTime(current)} / {formatTime(duration)}</span>
      </div>
      <div className="rebuttal-audio-controls">
        <button
          type="button"
          className="audio-ctrl-btn"
          aria-label={playing ? "Pause rebuttal audio" : "Play rebuttal audio"}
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
          aria-label="Seek rebuttal audio"
          onChange={(ev) => {
            const val = Number(ev.target.value);
            setCurrent(val);
            if (audioRef.current) audioRef.current.currentTime = val;
          }}
        />
        <button type="button" className="audio-ctrl-btn audio-ctrl-btn--ghost" aria-label="Replay rebuttal audio" onClick={replay}>
          ↺
        </button>
        <button type="button" className="audio-ctrl-btn audio-ctrl-btn--ghost" aria-label={`Playback speed ${String(rate)}x`} onClick={toggleRate}>
          {rate}×
        </button>
      </div>
    </div>
  );
}
