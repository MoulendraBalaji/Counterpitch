import { useEffect, useState, type ReactElement } from "react";

export function AudioPlayer({ audioBase64, mime }: { audioBase64: string; mime: string }): ReactElement {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    // Decode base64 safely into bytes; never inject model text into HTML.
    const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => { URL.revokeObjectURL(objectUrl); };
  }, [audioBase64, mime]);

  if (!url) return <p className="status">Preparing audio…</p>;

  return (
    <div>
      <p className="field-label">Hear the rebuttal</p>
      <audio controls src={url} aria-label="Coach rebuttal audio" />
    </div>
  );
}
