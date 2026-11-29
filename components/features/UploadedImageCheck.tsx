"use client";

import { FormEvent, useEffect, useState } from "react";
import { savedUploadedMediaAssessmentSchema, uploadedMediaHistorySummarySchema, type SavedUploadedMediaAssessment, type UploadedMediaHistorySummary } from "../../lib/contracts/media-assessment.ts";
import styles from "./UploadedImageCheck.module.css";

type ApiError = { error?: string };

async function readResult(response: Response): Promise<SavedUploadedMediaAssessment> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((payload as ApiError).error ?? `request_failed_${response.status}`);
  const parsed = savedUploadedMediaAssessmentSchema.safeParse(payload);
  if (!parsed.success) throw new Error("saved_image_result_invalid");
  return parsed.data;
}

function percent(value: number | null): string {
  return value === null ? "Unavailable" : `${Math.round(value * 100)}%`;
}

function errorText(error: string): string {
  const messages: Record<string, string> = {
    session_required: "Your analysis session is missing. Reload the page and try again.",
    same_origin_required: "The upload must come from this site.",
    media_file_too_large: "Choose an image smaller than 12 MB.",
    media_mime_type_invalid: "Use a valid JPEG, PNG, or WebP image.",
    media_dimensions_unavailable: "The image dimensions could not be read.",
    media_pixel_limit_exceeded: "This image has too many pixels to analyze safely.",
    media_file_empty: "Choose an image before analyzing.",
    media_analysis_failed: "The image could not be analyzed. Try a different image.",
  };
  return messages[error] ?? error.replaceAll("_", " ");
}

function limitationText(limitation: string): string {
  const messages: Record<string, string> = {
    sightengine_credentials_missing: "Deepfake assessment is not configured on the server.",
    serpapi_key_missing: "Reverse-image search is not configured on the server.",
    serpapi_upload_too_large: "Google Lens accepts uploaded images up to 500 KB; this image was not sent for reverse-image search.",
    serpapi_http_429: "Google Lens is rate limited right now. The search count is unknown.",
    sightengine_network_error: "Sightengine could not be reached; no manipulation result is available.",
  };
  return messages[limitation] ?? limitation.replaceAll("_", " ");
}

export default function UploadedImageCheck() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<SavedUploadedMediaAssessment | null>(null);
  const [history, setHistory] = useState<UploadedMediaHistorySummary[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadHistory(): Promise<void> {
    try {
      const response = await fetch("/api/media/history?limit=12", { cache: "no-store" });
      const payload = await response.json().catch(() => ({})) as { data?: unknown };
      if (!response.ok || !Array.isArray(payload.data)) throw new Error("image_history_unavailable");
      const parsed = uploadedMediaHistorySummarySchema.array().safeParse(payload.data);
      if (!parsed.success) throw new Error("image_history_invalid");
      setHistory(parsed.data);
      setHistoryError(false);
    } catch {
      setHistoryError(true);
    }
  }

  useEffect(() => { void loadHistory(); }, []);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = new FormData();
      data.append("image", file);
      const response = await fetch("/api/media/analyze", { method: "POST", body: data, cache: "no-store" });
      const saved = await readResult(response);
      setResult(saved);
      setNotice(saved.sharedCacheHit
        ? "This exact image already has a shared result. No provider requests were made."
        : saved.historySaved
          ? "Analysis saved to shared image history for every visitor."
          : "Analysis completed, but the shared result could not be saved.");
      await loadHistory();
    } catch (cause) {
      setError(errorText(cause instanceof Error ? cause.message : "media_analysis_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function showSavedResult(item: UploadedMediaHistorySummary): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await readResult(await fetch(`/api/media/history/${encodeURIComponent(item.id)}`, { cache: "no-store" }));
      setResult(saved);
      setNotice("Shared saved image result loaded. No image was uploaded and no provider request was made.");
    } catch (cause) {
      setError(errorText(cause instanceof Error ? cause.message : "saved_image_result_unavailable"));
    } finally {
      setBusy(false);
    }
  }

  function hideResult(): void {
    setResult(null);
    setNotice("Saved result hidden. Shared history is unchanged.");
  }

  const assessment = result?.deepfake;
  const reuse = result?.imageReuse;
  const earliest = reuse?.matches
    .filter((match) => match.observedDate)
    .sort((left, right) => Date.parse(left.observedDate!) - Date.parse(right.observedDate!))[0] ?? null;

  return (
    <section className={styles.panel} aria-labelledby="upload-image-title">
      <div className={styles.panelHeader}>
        <div><p className={styles.eyebrow}>DIRECT IMAGE CHECK</p><h2 id="upload-image-title">Analyze an image file</h2></div>
        <span className={styles.badge}>JPEG · PNG · WebP</span>
      </div>
      <p className={styles.intro}>Check image manipulation signals and search indexed pages for earlier appearances. This also works without an X post URL.</p>
      <form onSubmit={(event) => void analyze(event)} className={styles.form}>
        <label className={styles.filePicker}>
          <span>{file ? file.name : "Choose an image"}</span>
          <small>{file ? `${(file.size / 1024).toFixed(0)} KB` : "Maximum 12 MB"}</small>
          <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(null); setNotice(null); }} />
        </label>
        {previewUrl && <img className={styles.preview} src={previewUrl} alt="Preview of the selected image" />}
        <p className={styles.disclosure}>The app checks a shared SHA-256 history first. An exact image match reuses its saved result without provider requests. A new image is sent to Sightengine for one deepfake and AI-generated assessment request and, if it is 500 KB or smaller, SerpApi for one Google Lens search. The app stores the hash and result, never the uploaded image bytes or filename. Scores and search coverage are evidence signals, not proof of authenticity or original creation date.</p>
        <button className={styles.submit} type="submit" disabled={!file || busy}>{busy ? "Analyzing image…" : "Analyze image"}</button>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && !busy && <p className={styles.notice} role="status">{notice}</p>}
      <section className={styles.history} aria-labelledby="shared-image-history-title">
        <div className={styles.historyHeader}><div><p className={styles.eyebrow}>SHARED PUBLIC HISTORY</p><h3 id="shared-image-history-title">Saved image checks</h3></div><span>{history.length} saved</span></div>
        {history.length ? <ul className={styles.historyList}>{history.map((item) => <li key={item.id}>
          <button type="button" onClick={() => void showSavedResult(item)} disabled={busy} aria-pressed={result?.id === item.id}>
            <span className={styles.historyMark} aria-hidden="true">◈</span>
            <span className={styles.historyCopy}><strong>Image {item.sha256.slice(0, 12)}…</strong><small>{item.width} × {item.height} · {item.mimeType.replace("image/", "").toUpperCase()} · {new Date(item.savedAt).toLocaleString()}</small></span>
            <span className={styles.historyStatus}>Show saved result</span>
          </button>
        </li>)}</ul> : <p className={styles.historyEmpty}>{historyError ? "Shared image history is temporarily unavailable." : "No image results have been saved yet. New checks appear here for everyone."}</p>}
      </section>
      {result && assessment && reuse && <section className={styles.results} aria-live="polite" aria-label="Image analysis results">
        <div className={styles.resultHeading}><div><p className={styles.eyebrow}>{result.sharedCacheHit ? "SHARED SAVED RESULT" : "IMAGE ASSESSMENT"}</p><h3>SHA-256 {result.processing.sha256?.slice(0, 16) ?? "unavailable"}{result.processing.sha256 ? "…" : ""}</h3><small>{result.savedAt ? `Saved ${new Date(result.savedAt).toLocaleString()}` : "Shared history save unavailable"}</small></div><button type="button" className={styles.hideButton} onClick={hideResult}>Hide result</button></div>
        <div className={styles.usage}>Sightengine: {result.providerUsage.sightengine.requests} request(s), {result.providerUsage.sightengine.operations ?? "unknown"} operations · SerpApi: {result.providerUsage.serpapi.requests} request(s), {result.providerUsage.serpapi.searches ?? "unknown"} search(es){result.sharedCacheHit ? " · no new provider requests" : ""}</div>
        <div className={styles.resultGrid}>
          <article className={styles.resultCard}>
            <p className={styles.eyebrow}>MANIPULATION SIGNALS</p><h3>Image model assessment</h3>
            <div className={styles.scoreRow}><span>Deepfake signal</span><strong>{percent(assessment.models.deepfake.score)}</strong></div>
            <div className={styles.scoreRow}><span>AI-generated signal</span><strong>{percent(assessment.models.aiGenerated.score)}</strong></div>
            <p className={styles.status}>Status: {assessment.status.replaceAll("_", " ")}</p>
            <p className={styles.caveat}>Model scores can be wrong and do not establish whether a picture is authentic.</p>
            {assessment.limitations.length > 0 && <p className={styles.providerNote}>{assessment.limitations.map(limitationText).join(" · ")}</p>}
          </article>
          <article className={styles.resultCard}>
            <p className={styles.eyebrow}>IMAGE REUSE</p><h3>Indexed appearances</h3>
            <p className={styles.status}>Status: {reuse.status.replaceAll("_", " ")} · {reuse.matches.length} match(es)</p>
            <p className={styles.caveat}>{reuse.coverageNote}</p>
            {earliest && <p className={styles.earliest}><strong>Earliest dated indexed result:</strong> {earliest.providerDateLabel ?? new Date(earliest.observedDate!).toLocaleDateString()} · {earliest.domain}. This is an indexed result date, not proof of when the image was created.</p>}
            {reuse.matches.length > 0 ? <ul className={styles.matches}>{reuse.matches.map((match) => <li key={match.id}>
              {match.thumbnailUrl && <img src={match.thumbnailUrl} alt="Matched image thumbnail" />}
              <div><a href={match.pageUrl} target="_blank" rel="noreferrer">{match.title ?? match.domain}</a><span>{match.domain} · {match.matchKind.replaceAll("_", " ")}</span><small>{match.providerDateLabel ?? "Date not provided"} · {match.dateQuality.replaceAll("_", " ")}</small></div>
            </li>)}</ul> : <p className={styles.noMatches}>{reuse.status === "no_matches_found" ? "No matches were found in the provider’s indexed coverage." : "Reverse-image search is unavailable for this upload."}</p>}
            {reuse.status === "unavailable" && reuse.limitations.length > 0 && <p className={styles.providerNote}>{reuse.limitations.map(limitationText).join(" · ")}</p>}
          </article>
        </div>
      </section>}
    </section>
  );
}
