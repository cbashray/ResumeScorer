import { type ChangeEvent, type FormEvent, useId } from "react";
import { UploadIcon } from "./Icons";

export const PRIVACY_COPY =
  "If ticked, your resume text (emails, phone numbers and links removed) and the job description go to NVIDIA, or to Groq as fallback. Leave it unticked to send them nothing. Your PDF is uploaded to this app's server and never stored.";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface MatchViewProps {
  file: File | null;
  fileError: string | null;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  jobDescription: string;
  onJobDescriptionChange: (value: string) => void;
  skillWeight: number;
  onSkillWeightChange: (value: number) => void;
  includeSuggestions: boolean;
  onIncludeSuggestionsChange: (checked: boolean) => void;
  maxPdfMb: number;
  maxJdChars: number;
  loading: boolean;
  error: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function MatchView({
  file,
  fileError,
  onFileChange,
  jobDescription,
  onJobDescriptionChange,
  skillWeight,
  onSkillWeightChange,
  includeSuggestions,
  onIncludeSuggestionsChange,
  maxPdfMb,
  maxJdChars,
  loading,
  error,
  onSubmit,
}: MatchViewProps) {
  const fileId = useId();
  const jdId = useId();
  const weightId = useId();
  const suggestId = useId();
  const skillPct = Math.round(skillWeight * 100);

  return (
    <div className="match-screen">
      <div className="hero">
        <span className="hero-kicker">&gt; grounded skill matching</span>
        <h1 className="hero-title">Score your resume against the job.</h1>
        <p className="hero-subtitle">
          Every matched skill is backed by a verbatim line from your resume.
        </p>
      </div>

      <form className="match-grid" onSubmit={onSubmit} noValidate>
        <div className="match-card">
          <div className="meta-row">
            <span>01 / resume.pdf</span>
            <span>max {maxPdfMb} MB</span>
          </div>

          <label className="file-dropzone" htmlFor={fileId}>
            <div className="file-dropzone-row">
              <UploadIcon />
              <span className="file-dropzone-label">
                {file ? file.name : "Choose PDF"}
              </span>
            </div>
            {file && (
              <span className="file-dropzone-meta">
                {formatBytes(file.size)} · Click to replace
              </span>
            )}
            <input
              id={fileId}
              type="file"
              accept=".pdf,application/pdf"
              aria-label="Resume PDF"
              className="visually-hidden-file"
              onChange={onFileChange}
              aria-invalid={Boolean(fileError)}
            />
          </label>

          {fileError && (
            <div className="alert alert-error" role="alert">
              {fileError}
            </div>
          )}

          <div className="meta-row">
            <label htmlFor={jdId}>02 / job_description</label>
            <span
              className={
                jobDescription.length > maxJdChars ? "over-limit" : undefined
              }
              aria-live="polite"
            >
              {jobDescription.length.toLocaleString()} /{" "}
              {maxJdChars.toLocaleString()}
            </span>
          </div>

          <textarea
            id={jdId}
            className="match-textarea"
            aria-label="Job description"
            placeholder="Paste the full job description here..."
            value={jobDescription}
            onChange={(e) => onJobDescriptionChange(e.target.value)}
          />
        </div>

        <aside className="match-aside">
          <div className="aside-card">
            <span className="meta-row">
              <span>03 / skill_weight = {skillWeight.toFixed(2)}</span>
            </span>
            <input
              id={weightId}
              type="range"
              min="0"
              max="100"
              step="5"
              value={skillPct}
              aria-label="Skill weight"
              className="range-input"
              onChange={(e) =>
                onSkillWeightChange(
                  Number((parseFloat(e.target.value) / 100).toFixed(2))
                )
              }
            />
            <div className="slider-labels">
              <span>{100 - skillPct}% similarity</span>
              <span>{skillPct}% skills</span>
            </div>
          </div>

          <div className="aside-card aside-card-ai">
            <label htmlFor={suggestId} className="checkbox-row">
              <input
                id={suggestId}
                type="checkbox"
                className="checkbox-input"
                checked={includeSuggestions}
                onChange={(e) => onIncludeSuggestionsChange(e.target.checked)}
              />
              <span>Include LLM suggestions</span>
            </label>
            <p className="privacy-copy">{PRIVACY_COPY}</p>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? "Matching..." : "Run match"}
          </button>
        </aside>
      </form>
    </div>
  );
}
