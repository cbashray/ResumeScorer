import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ApiError,
  createJob,
  deleteJob,
  fetchHealth,
  listJobs,
  matchResume,
  rankSavedJobs,
} from "./api";
import { Header } from "./components/Header";
import { MatchView } from "./components/MatchView";
import { ResultView } from "./components/ResultView";
import { SavedJobsView } from "./components/SavedJobsView";
import { getOrCreateSessionId } from "./session";
import { applyTheme, getInitialTheme, saveTheme } from "./theme";
import type { Theme } from "./theme";
import type { HealthResponse, JobResponse, MatchResponse, RankedJobResult } from "./types";

type ActiveTab = "single" | "saved";

const DEFAULT_MAX_PDF_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_JD_CHARS = 30000;
const DEFAULT_MAX_JOBS_PER_SESSION = 20;
const MAX_JOB_TITLE_CHARS = 200;
const DEFAULT_SKILL_WEIGHT = 0.6;

function validatePdfFile(file: File | null, maxBytes: number): string | null {
  if (!file) {
    return "Please upload a PDF file (.pdf only).";
  }
  const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");
  const hasValidMime = file.type === "" || file.type === "application/pdf";
  if (!hasPdfExtension || !hasValidMime) {
    return "Please upload a PDF file (.pdf only).";
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return `PDF file exceeds the ${maxMb} MB limit.`;
  }
  return null;
}

function validateJobDescription(text: string, maxChars: number): string | null {
  if (!text.trim()) {
    return "Please enter a job description.";
  }
  if (text.length > maxChars) {
    return `Job description exceeds the ${maxChars.toLocaleString()} character limit.`;
  }
  return null;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "An unexpected error occurred. Please try again.";
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("single");
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sessionId] = useState<string>(() => getOrCreateSessionId());

  // Single match state
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singleFileError, setSingleFileError] = useState<string | null>(null);
  const [jobDescription, setJobDescription] = useState("");
  const [singleSkillWeight, setSingleSkillWeight] = useState<number>(DEFAULT_SKILL_WEIGHT);
  const [singleIncludeSuggestions, setSingleIncludeSuggestions] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleResult, setSingleResult] = useState<MatchResponse | null>(null);

  // Saved jobs state
  const [jobs, setJobs] = useState<JobResponse[]>([]);
  const [jobsCount, setJobsCount] = useState(0);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [newJobTitle, setNewJobTitle] = useState("");
  const [newJobDescription, setNewJobDescription] = useState("");
  const [savingJob, setSavingJob] = useState(false);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);

  // Rank saved jobs state
  const [rankFile, setRankFile] = useState<File | null>(null);
  const [rankFileError, setRankFileError] = useState<string | null>(null);
  const [rankSkillWeight, setRankSkillWeight] = useState<number>(DEFAULT_SKILL_WEIGHT);
  const [rankIncludeSuggestions, setRankIncludeSuggestions] = useState(false);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankError, setRankError] = useState<string | null>(null);
  const [rankedResults, setRankedResults] = useState<RankedJobResult[] | null>(null);

  const maxPdfBytes = health?.max_pdf_bytes ?? DEFAULT_MAX_PDF_BYTES;
  const maxJdChars = health?.max_jd_chars ?? DEFAULT_MAX_JD_CHARS;
  const maxJobsPerSession = health?.max_jobs_per_session ?? DEFAULT_MAX_JOBS_PER_SESSION;
  const databaseConfigured = health ? health.database_configured : true;

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  function handleToggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    saveTheme(next);
    applyTheme(next);
    setTheme(next);
  }

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        // Keep safe client defaults if /api/health is unreachable.
      });
    return () => {
      active = false;
    };
  }, []);

  const loadSavedJobs = useCallback(async () => {
    setJobsLoading(true);
    setJobsError(null);
    try {
      const data = await listJobs();
      setJobs(data.jobs);
      setJobsCount(data.count);
      if (data.max_jobs_per_session) {
        setHealth((prev) =>
          prev ? { ...prev, max_jobs_per_session: data.max_jobs_per_session } : prev,
        );
      }
    } catch (err) {
      setJobsError(extractErrorMessage(err));
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "saved" && databaseConfigured) {
      void loadSavedJobs();
    }
  }, [activeTab, databaseConfigured, loadSavedJobs]);

  const sortedRankedResults = useMemo(() => {
    if (!rankedResults) return null;
    return [...rankedResults].sort((a, b) => b.match.match_score - a.match.match_score);
  }, [rankedResults]);

  function handleSingleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSingleFile(null);
      setSingleFileError(null);
      return;
    }
    const validationError = validatePdfFile(file, maxPdfBytes);
    if (validationError) {
      setSingleFile(null);
      setSingleFileError(validationError);
      setSingleError(null);
      event.target.value = "";
      return;
    }
    setSingleFile(file);
    setSingleFileError(null);
    setSingleError(null);
  }

  async function handleSingleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSingleError(null);

    const fileError = validatePdfFile(singleFile, maxPdfBytes);
    if (fileError) {
      setSingleFileError(fileError);
      return;
    }

    const jdError = validateJobDescription(jobDescription, maxJdChars);
    if (jdError) {
      setSingleError(jdError);
      return;
    }

    setSingleLoading(true);
    setSingleResult(null);
    try {
      const response = await matchResume({
        resume: singleFile!,
        jobDescription,
        skillWeight: singleSkillWeight,
        includeSuggestions: singleIncludeSuggestions,
        llmConsent: singleIncludeSuggestions,
      });
      setSingleResult(response);
    } catch (err) {
      setSingleError(extractErrorMessage(err));
    } finally {
      setSingleLoading(false);
    }
  }

  async function handleSaveJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJobsError(null);

    const trimmedTitle = newJobTitle.trim();
    if (!trimmedTitle) {
      setJobsError("Please enter a job title.");
      return;
    }
    if (trimmedTitle.length > MAX_JOB_TITLE_CHARS) {
      setJobsError(`Job title exceeds the ${MAX_JOB_TITLE_CHARS} character limit.`);
      return;
    }

    const descError = validateJobDescription(newJobDescription, maxJdChars);
    if (descError) {
      setJobsError(descError);
      return;
    }

    setSavingJob(true);
    try {
      const created = await createJob(trimmedTitle, newJobDescription);
      setJobs((prev) => [created, ...prev]);
      setJobsCount((prev) => prev + 1);
      setNewJobTitle("");
      setNewJobDescription("");
    } catch (err) {
      setJobsError(extractErrorMessage(err));
    } finally {
      setSavingJob(false);
    }
  }

  async function handleDeleteJob(jobId: string) {
    setJobsError(null);
    setDeletingJobId(jobId);
    try {
      await deleteJob(jobId);
      setJobs((prev) => prev.filter((job) => job.id !== jobId));
      setJobsCount((prev) => Math.max(0, prev - 1));
      setRankedResults((prev) => (prev ? prev.filter((item) => item.job.id !== jobId) : prev));
    } catch (err) {
      setJobsError(extractErrorMessage(err));
    } finally {
      setDeletingJobId(null);
    }
  }

  function handleRankFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setRankFile(null);
      setRankFileError(null);
      return;
    }
    const validationError = validatePdfFile(file, maxPdfBytes);
    if (validationError) {
      setRankFile(null);
      setRankFileError(validationError);
      setRankError(null);
      event.target.value = "";
      return;
    }
    setRankFile(file);
    setRankFileError(null);
    setRankError(null);
  }

  async function handleRankSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRankError(null);

    const fileError = validatePdfFile(rankFile, maxPdfBytes);
    if (fileError) {
      setRankFileError(fileError);
      return;
    }

    setRankLoading(true);
    setRankedResults(null);
    try {
      const response = await rankSavedJobs({
        resume: rankFile!,
        skillWeight: rankSkillWeight,
        includeSuggestions: rankIncludeSuggestions,
        llmConsent: rankIncludeSuggestions,
      });
      setRankedResults(response.results);
    } catch (err) {
      setRankError(extractErrorMessage(err));
    } finally {
      setRankLoading(false);
    }
  }

  return (
    <div className="page-shell">
      <div className="page-inner">
        <Header
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />

        <main className="app-main">
          {activeTab === "single" ? (
            singleResult ? (
              <ResultView result={singleResult} onBack={() => setSingleResult(null)} />
            ) : (
              <MatchView
                file={singleFile}
                fileError={singleFileError}
                onFileChange={handleSingleFileChange}
                jobDescription={jobDescription}
                onJobDescriptionChange={(value) => {
                  setJobDescription(value);
                  if (singleError) setSingleError(null);
                }}
                skillWeight={singleSkillWeight}
                onSkillWeightChange={setSingleSkillWeight}
                includeSuggestions={singleIncludeSuggestions}
                onIncludeSuggestionsChange={setSingleIncludeSuggestions}
                maxPdfMb={Math.round(maxPdfBytes / (1024 * 1024))}
                maxJdChars={maxJdChars}
                loading={singleLoading}
                error={singleError}
                onSubmit={(event) => void handleSingleSubmit(event)}
              />
            )
          ) : (
            <SavedJobsView
              databaseConfigured={databaseConfigured}
              jobs={jobs}
              jobsCount={jobsCount}
              maxJobsPerSession={maxJobsPerSession}
              maxJobTitleChars={MAX_JOB_TITLE_CHARS}
              maxJdChars={maxJdChars}
              jobsLoading={jobsLoading}
              jobsError={jobsError}
              newJobTitle={newJobTitle}
              onNewJobTitleChange={setNewJobTitle}
              newJobDescription={newJobDescription}
              onNewJobDescriptionChange={setNewJobDescription}
              savingJob={savingJob}
              onSaveJob={(event) => void handleSaveJob(event)}
              deletingJobId={deletingJobId}
              onDeleteJob={(jobId) => void handleDeleteJob(jobId)}
              rankFile={rankFile}
              rankFileError={rankFileError}
              onRankFileChange={handleRankFileChange}
              rankSkillWeight={rankSkillWeight}
              onRankSkillWeightChange={setRankSkillWeight}
              rankIncludeSuggestions={rankIncludeSuggestions}
              onRankIncludeSuggestionsChange={setRankIncludeSuggestions}
              rankLoading={rankLoading}
              rankError={rankError}
              onRankSubmit={(event) => void handleRankSubmit(event)}
              sortedRankedResults={sortedRankedResults}
            />
          )}
        </main>

        <footer className="app-footer">
          <span>
            No accounts needed · Private session ID ({sessionId.slice(0, 8)}…) · Resumes are never
            stored
          </span>
          <span className="footer-credit">
            Forked from{" "}
            <a href="https://github.com/kedarikolluri/ResumeScorer">
              https://github.com/kedarikolluri/ResumeScorer
            </a>
          </span>
        </footer>
      </div>
    </div>
  );
}
