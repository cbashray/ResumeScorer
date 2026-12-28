import { useEffect, useId, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { JobResponse, RankedJobResult } from "../types";
import { TrashIcon } from "./Icons";
import { MatchBreakdown } from "./MatchBreakdown";
import { PRIVACY_COPY } from "./MatchView";
import { formatScore, getRankScoreTone } from "./ScoreBar";

function previewDescription(text: string, limit = 160): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, limit)}…`;
}

export interface SavedJobsViewProps {
  databaseConfigured: boolean;
  jobs: JobResponse[];
  jobsCount: number;
  maxJobsPerSession: number;
  maxJobTitleChars: number;
  maxJdChars: number;
  jobsLoading: boolean;
  jobsError: string | null;
  newJobTitle: string;
  onNewJobTitleChange: (value: string) => void;
  newJobDescription: string;
  onNewJobDescriptionChange: (value: string) => void;
  savingJob: boolean;
  onSaveJob: (event: FormEvent<HTMLFormElement>) => void;
  deletingJobId: string | null;
  onDeleteJob: (jobId: string) => void;
  rankFile: File | null;
  rankFileError: string | null;
  onRankFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  rankSkillWeight: number;
  onRankSkillWeightChange: (value: number) => void;
  rankIncludeSuggestions: boolean;
  onRankIncludeSuggestionsChange: (checked: boolean) => void;
  rankLoading: boolean;
  rankError: string | null;
  onRankSubmit: (event: FormEvent<HTMLFormElement>) => void;
  sortedRankedResults: RankedJobResult[] | null;
}

export function SavedJobsView({
  databaseConfigured,
  jobs,
  jobsCount,
  maxJobsPerSession,
  maxJobTitleChars,
  maxJdChars,
  jobsLoading,
  jobsError,
  newJobTitle,
  onNewJobTitleChange,
  newJobDescription,
  onNewJobDescriptionChange,
  savingJob,
  onSaveJob,
  deletingJobId,
  onDeleteJob,
  rankFile,
  rankFileError,
  onRankFileChange,
  rankSkillWeight,
  onRankSkillWeightChange,
  rankIncludeSuggestions,
  onRankIncludeSuggestionsChange,
  rankLoading,
  rankError,
  onRankSubmit,
  sortedRankedResults,
}: SavedJobsViewProps) {
  const rankFileId = useId();
  const rankWeightId = useId();
  const rankSuggestId = useId();
  const rankSkillPct = Math.round(rankSkillWeight * 100);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!sortedRankedResults) {
      setExpandedIds(new Set());
      return;
    }
    const next = new Set<string>();
    for (const entry of sortedRankedResults) {
      const hasSuggestions =
        Array.isArray(entry.match.suggestions) && entry.match.suggestions.length > 0;
      const hasNotice = Boolean(entry.match.suggestions_notice?.trim());
      if (hasSuggestions || hasNotice) {
        next.add(entry.job.id);
      }
    }
    setExpandedIds(next);
  }, [sortedRankedResults]);

  function toggleExpanded(jobId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) {
        next.delete(jobId);
      } else {
        next.add(jobId);
      }
      return next;
    });
  }

  return (
    <div className="saved-screen">
      <h1 className="saved-title">Saved jobs</h1>

      {!databaseConfigured && (
        <div className="alert alert-warning" role="alert">
          Saved jobs are unavailable because the backend database is not configured (
          <code>database_configured: false</code>). You can still use the Match Single Job tab
          without a database.
        </div>
      )}

      <div className="saved-grid">
        <form
          className="add-job-card"
          onSubmit={onSaveJob}
          noValidate
          aria-label="Save a job description"
        >
          <div className="meta-row">
            <span>new_job</span>
            <span aria-label="Saved jobs count">
              {jobsCount} / {maxJobsPerSession} saved
            </span>
          </div>

          <input
            type="text"
            className="saved-input"
            aria-label="Job title"
            maxLength={maxJobTitleChars}
            placeholder="e.g., Senior Backend Engineer"
            value={newJobTitle}
            onChange={(e) => onNewJobTitleChange(e.target.value)}
            disabled={!databaseConfigured}
          />
          <span className="counter-end">
            {newJobTitle.length} / {maxJobTitleChars}
          </span>

          <textarea
            className="saved-textarea"
            aria-label="Job description to save"
            placeholder="Paste the job description to save..."
            value={newJobDescription}
            onChange={(e) => onNewJobDescriptionChange(e.target.value)}
            disabled={!databaseConfigured}
          />
          <span
            className={`counter-end${newJobDescription.length > maxJdChars ? " over-limit" : ""}`}
          >
            {newJobDescription.length.toLocaleString()} / {maxJdChars.toLocaleString()}
          </span>

          {jobsError && (
            <div className="alert alert-error" role="alert">
              {jobsError}
            </div>
          )}

          <button
            type="submit"
            className="btn-save"
            disabled={!databaseConfigured || savingJob}
          >
            {savingJob ? "Saving..." : "Save Job"}
          </button>
        </form>

        <section className="saved-right" aria-label="Saved jobs and ranking">
          <form className="rank-bar" onSubmit={onRankSubmit} noValidate>
            <div className="rank-bar-top">
              <div className="rank-file-group">
                <label className="file-picker-btn" htmlFor={rankFileId}>
                  <span>{rankFile ? rankFile.name : "Choose PDF"}</span>
                  <input
                    id={rankFileId}
                    type="file"
                    accept=".pdf,application/pdf"
                    aria-label="Resume for ranking"
                    className="visually-hidden-file"
                    onChange={onRankFileChange}
                    aria-invalid={Boolean(rankFileError)}
                    disabled={!databaseConfigured}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="btn-rank"
                disabled={!databaseConfigured || rankLoading}
              >
                {rankLoading ? "Ranking..." : "Rank Saved Jobs"}
              </button>
            </div>

            <label htmlFor={rankWeightId} className="rank-slider-label">
              <span>skill_weight = {rankSkillWeight.toFixed(2)}</span>
              <input
                id={rankWeightId}
                type="range"
                min="0"
                max="100"
                step="5"
                value={rankSkillPct}
                aria-label="Skill weight for ranking"
                className="rank-slider-input"
                onChange={(e) =>
                  onRankSkillWeightChange(Number((parseFloat(e.target.value) / 100).toFixed(2)))
                }
                disabled={!databaseConfigured}
              />
            </label>

            <label htmlFor={rankSuggestId} className="rank-checkbox-row">
              <input
                id={rankSuggestId}
                type="checkbox"
                className="checkbox-input"
                checked={rankIncludeSuggestions}
                onChange={(e) => onRankIncludeSuggestionsChange(e.target.checked)}
                disabled={!databaseConfigured}
              />
              <span>Include LLM suggestions</span>
            </label>

            <p className="privacy-copy-sm">{PRIVACY_COPY}</p>

            {rankFileError && (
              <div className="alert alert-error" role="alert">
                {rankFileError}
              </div>
            )}

            {rankError && (
              <div className="alert alert-error" role="alert">
                {rankError}
              </div>
            )}
          </form>

          {!databaseConfigured ? (
            <div className="empty-card">Database storage is disabled.</div>
          ) : jobsLoading ? (
            <div className="empty-card">Loading saved jobs...</div>
          ) : sortedRankedResults !== null ? (
            <section
              aria-label="Ranked Job Results"
              style={{ display: "flex", flexDirection: "column", gap: "14px" }}
            >
              {sortedRankedResults.length === 0 ? (
                <div className="empty-card">No saved jobs were available to rank.</div>
              ) : (
                sortedRankedResults.map((entry, idx) => {
                  const isExpanded = expandedIds.has(entry.job.id);
                  const tone = getRankScoreTone(entry.match.match_score);
                  return (
                    <article
                      key={entry.job.id}
                      className="job-card"
                      aria-label={`Rank #${idx + 1}: ${entry.job.title}`}
                    >
                      <div className="job-card-row">
                        <span
                          className={`rank-score rank-score-${tone}`}
                          data-score-tone={tone}
                        >
                          {formatScore(entry.match.match_score)}
                        </span>
                        <div className="job-card-info">
                          <div className="job-card-title-row">
                            <span className="job-card-title">{entry.job.title}</span>
                            <span className="job-rank-pill">#{idx + 1}</span>
                          </div>
                          <span className="job-card-meta">
                            {entry.match.missing_skills.length > 0
                              ? `Missing: ${entry.match.missing_skills.join(", ")}`
                              : "No missing skills found"}
                          </span>
                        </div>
                        <div className="job-card-actions">
                          <button
                            type="button"
                            className="btn-details"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpanded(entry.job.id)}
                          >
                            {isExpanded ? "Hide" : "Details"}
                          </button>
                          <button
                            type="button"
                            className="btn-delete"
                            onClick={() => onDeleteJob(entry.job.id)}
                            disabled={deletingJobId === entry.job.id}
                            aria-label={`Delete ${entry.job.title}`}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>

                      {!isExpanded && entry.match.suggestions_notice?.trim() && (
                        <div className="alert alert-info" role="status">
                          {entry.match.suggestions_notice}
                        </div>
                      )}

                      {isExpanded && (
                        <div className="job-card-details">
                          <div className="score-metrics-row">
                            <span>skill_overlap: {formatScore(entry.match.skill_score)}</span>
                            <span className="metric-info">
                              embedding_similarity: {formatScore(entry.match.embedding_score)}
                            </span>
                          </div>
                          <MatchBreakdown result={entry.match} />
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          ) : jobs.length === 0 ? (
            <div className="empty-card">
              No jobs saved yet. Add a job description to start ranking.
            </div>
          ) : (
            <ul className="jobs-list">
              {jobs.map((job) => (
                <li key={job.id} className="job-card">
                  <div className="job-card-row">
                    <div className="job-card-info">
                      <span className="job-card-title">{job.title}</span>
                      <span className="job-card-meta">
                        {job.chunk_count} {job.chunk_count === 1 ? "chunk" : "chunks"} ·{" "}
                        {previewDescription(job.description)}
                      </span>
                    </div>
                    <div className="job-card-actions">
                      <button
                        type="button"
                        className="btn-delete"
                        onClick={() => onDeleteJob(job.id)}
                        disabled={deletingJobId === job.id}
                        aria-label={`Delete ${job.title}`}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
