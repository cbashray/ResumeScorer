// @ts-expect-error -- @types/node is not installed in frontend devDependencies
import { readFileSync } from "node:fs";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { matchResume } from "./api";
import { SESSION_STORAGE_KEY } from "./session";
import { THEME_STORAGE_KEY } from "./theme";
import type { HealthResponse, JobResponse, MatchResponse } from "./types";

const SESSION_ID_REGEX = /^[A-Za-z0-9-]{16,64}$/;

const DEFAULT_HEALTH: HealthResponse = {
  status: "ok",
  database_configured: true,
  llm_configured: true,
  llm_provider: "openai",
  max_jobs_per_session: 20,
  max_pdf_bytes: 5 * 1024 * 1024,
  max_resume_chars: 50000,
  max_jd_chars: 30000,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makePdfFile(name = "resume.pdf", sizeBytes = 1024): File {
  const bytes = new Uint8Array(sizeBytes);
  // Start with %PDF- header bytes
  const header = [0x25, 0x50, 0x44, 0x46, 0x2d];
  header.forEach((b, i) => {
    if (i < bytes.length) bytes[i] = b;
  });
  return new File([bytes], name, { type: "application/pdf" });
}

function extractInlineThemeScript(): string {
  const html: string = readFileSync("index.html", "utf8");
  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  if (!headMatch) {
    throw new Error("Could not find <head> in index.html");
  }
  const scriptMatch = headMatch[1].match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/i);
  if (!scriptMatch) {
    throw new Error("Could not find inline <script> inside <head> of index.html");
  }
  return scriptMatch[1];
}

function assertFooter(storedId: string) {
  const footer = screen.getByRole("contentinfo");
  expect(footer).toHaveTextContent(`Private session ID (${storedId.slice(0, 8)}…)`);
  expect(footer).toHaveTextContent("Forked from");
  const link = within(footer).getByRole("link", {
    name: "https://github.com/kedarikolluri/ResumeScorer",
  });
  expect(link).toHaveAttribute("href", "https://github.com/kedarikolluri/ResumeScorer");
}

describe("Resume Scorer App", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.style.colorScheme = "";
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("generates and persists a random session ID in localStorage and sends X-Session-Id header", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DEFAULT_HEALTH));

    render(<App />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/health",
        expect.objectContaining({ method: "GET" }),
      );
    });

    const storedId = localStorage.getItem(SESSION_STORAGE_KEY);
    expect(storedId).not.toBeNull();
    expect(storedId!).toMatch(SESSION_ID_REGEX);

    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Session-Id")).toBe(storedId);
  });

  it("rejects non-PDF files and oversized >5 MB PDFs without calling /api/match", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DEFAULT_HEALTH));
    const user = userEvent.setup({ applyAccept: false });

    render(<App />);
    const fileInput = screen.getByLabelText(/Resume PDF/i);

    const txtFile = new File(["plain text resume"], "notes.txt", { type: "text/plain" });
    await user.upload(fileInput, txtFile);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please upload a PDF file (.pdf only).",
    );

    const hugePdf = makePdfFile("huge.pdf", 5 * 1024 * 1024 + 1);
    await user.upload(fileInput, hugePdf);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "PDF file exceeds the 5 MB limit.",
    );

    await user.type(
      screen.getByRole("textbox", { name: /Job description/i }),
      "Looking for Python and PostgreSQL experience.",
    );
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    const matchCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/match");
    expect(matchCalls).toHaveLength(0);
  });

  it("submits Single Match with unchecked LLM suggestions by default and renders grounded results", async () => {
    const matchPayload: MatchResponse = {
      match_score: 74.5,
      skill_score: 66.7,
      embedding_score: 86.2,
      matched_skills: ["Python", "PostgreSQL"],
      missing_skills: ["Kubernetes"],
      supporting_lines: {
        Python: ["Built FastAPI services in Python for internal analytics."],
        PostgreSQL: ["Designed PostgreSQL schemas and tuned slow queries."],
      },
      suggestions: null,
      missing_skill_guidance: null,
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchPayload);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    const checkbox = screen.getByRole("checkbox", {
      name: /Include LLM suggestions/i,
    });
    expect(checkbox).not.toBeChecked();

    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(
      screen.getByRole("textbox", { name: /Job description/i }),
      "Seeking engineer with Python, PostgreSQL, and Kubernetes.",
    );
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    await waitFor(() => {
      expect(screen.getByRole("progressbar", { name: /Match Score/i })).toHaveAttribute(
        "aria-valuenow",
        "75",
      );
    });

    const matchCall = fetchMock.mock.calls.find(([url]) => url === "/api/match");
    expect(matchCall).toBeDefined();
    const formData = matchCall![1]?.body as FormData;
    expect(formData.get("include_suggestions")).toBe("false");
    expect(formData.get("llm_consent")).toBe("false");
    expect(formData.get("skill_weight")).toBe("0.6");
    expect(formData.get("job_description")).toBe(
      "Seeking engineer with Python, PostgreSQL, and Kubernetes.",
    );

    const headers = new Headers(matchCall![1]?.headers);
    expect(headers.get("X-Session-Id")).toMatch(SESSION_ID_REGEX);

    expect(screen.getByText("74.5")).toBeInTheDocument();
    expect(screen.getByText("skill_overlap: 66.7")).toBeInTheDocument();
    expect(screen.getByText("embedding_similarity: 86.2")).toBeInTheDocument();

    const matchedSection = screen.getByRole("region", { name: /Matched Skills/i });
    expect(within(matchedSection).getByText("Python")).toBeInTheDocument();
    expect(within(matchedSection).getByText("PostgreSQL")).toBeInTheDocument();
    expect(
      within(matchedSection).getByText("Built FastAPI services in Python for internal analytics."),
    ).toBeInTheDocument();
    expect(
      within(matchedSection).getByText("Designed PostgreSQL schemas and tuned slow queries."),
    ).toBeInTheDocument();

    const missingSection = screen.getByRole("region", { name: /Missing Skills/i });
    expect(within(missingSection).getByText("Kubernetes")).toBeInTheDocument();
    expect(
      screen.getAllByText("Add these only if you have used them."),
    ).toHaveLength(1);
    expect(screen.queryByText(/\/\/ sample result/i)).not.toBeInTheDocument();
  });

  it("shows LLM privacy notice and sends consent when checked, rendering cited suggestions and guidance", async () => {
    const matchWithSuggestions: MatchResponse = {
      match_score: 68.0,
      skill_score: 50.0,
      embedding_score: 95.0,
      matched_skills: ["Python"],
      missing_skills: ["Docker"],
      supporting_lines: {
        Python: ["Developed Python ETL scripts processing 10k rows daily."],
      },
      suggestions: [
        {
          suggestion: "Move your ETL pipeline bullet higher to highlight Python data work.",
          cited_line: "Developed Python ETL scripts processing 10k rows daily.",
        },
      ],
      missing_skill_guidance: [
        {
          skill: "Docker",
          message: "Docker: add this only if you have used it.",
        },
      ],
      suggestions_provider: "openai",
      discarded_suggestions_count: 1,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchWithSuggestions);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    expect(
      screen.getByText(/your resume text \(emails, phone numbers and links removed\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/NVIDIA/i)).toBeInTheDocument();
    expect(screen.getByText(/Groq/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Your PDF is uploaded to this app's server and never stored\./i),
    ).toBeInTheDocument();

    const checkbox = screen.getByRole("checkbox", {
      name: /Include LLM suggestions/i,
    });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Need Python and Docker.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Move your ETL pipeline bullet higher/i),
      ).toBeInTheDocument();
    });

    const matchCall = fetchMock.mock.calls.find(([url]) => url === "/api/match");
    const formData = matchCall![1]?.body as FormData;
    expect(formData.get("include_suggestions")).toBe("true");
    expect(formData.get("llm_consent")).toBe("true");

    const suggestionsSection = screen.getByRole("region", {
      name: /^Suggestions$/i,
    });
    const listItems = within(suggestionsSection).getAllByRole("listitem");
    expect(listItems).toHaveLength(1);
    const actionEl = within(listItems[0]).getByText(/Move your ETL pipeline bullet higher/i);
    const citeEl = within(listItems[0]).getByText(
      "From your resume: Developed Python ETL scripts processing 10k rows daily.",
    );
    expect(actionEl).toHaveTextContent(
      "1. Move your ETL pipeline bullet higher to highlight Python data work.",
    );
    expect(
      actionEl.compareDocumentPosition(citeEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(suggestionsSection).getByText(/1 suggestion was discarded/i)).toBeInTheDocument();

    const missingSection = screen.getByRole("region", { name: /Missing Skills/i });
    expect(within(missingSection).getByText("Docker")).toBeInTheDocument();
    expect(
      screen.getAllByText("Add these only if you have used them."),
    ).toHaveLength(1);
  });

  it("shows empty suggestions message when no wording changes remain", async () => {
    const matchWithEmptySuggestions: MatchResponse = {
      match_score: 70.0,
      skill_score: 60.0,
      embedding_score: 85.0,
      matched_skills: ["Python"],
      missing_skills: ["Docker"],
      supporting_lines: {
        Python: ["Developed Python ETL scripts processing 10k rows daily."],
      },
      suggestions: [],
      missing_skill_guidance: [
        {
          skill: "Docker",
          message: "Docker: add this only if you have used it.",
        },
      ],
      suggestions_provider: "openai",
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchWithEmptySuggestions);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("checkbox", { name: /Include LLM suggestions/i }));
    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Need Python and Docker.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    const suggestionsSection = await screen.findByRole("region", {
      name: /^Suggestions$/i,
    });
    expect(
      within(suggestionsSection).getByText("No wording changes suggested."),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Add these only if you have used them."),
    ).toHaveLength(1);
  });

  it("supports saving, listing with cap, deleting, and ranking jobs in score order", async () => {
    const initialJob: JobResponse = {
      id: "job-1",
      title: "Frontend Engineer",
      description: "React and TypeScript UI development.",
      chunk_count: 1,
      created_at: "2026-12-26T00:00:00Z",
    };

    const createdJob: JobResponse = {
      id: "job-2",
      title: "Backend Python Engineer",
      description: "FastAPI, Python, PostgreSQL backend APIs.",
      chunk_count: 2,
      created_at: "2026-12-26T01:00:00Z",
    };

    let savedJobs: JobResponse[] = [initialJob];

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (url === "/api/jobs" && (!init?.method || init.method === "GET")) {
        return jsonResponse({
          jobs: savedJobs,
          count: savedJobs.length,
          max_jobs_per_session: 20,
        });
      }
      if (url === "/api/jobs" && init?.method === "POST") {
        savedJobs = [createdJob, ...savedJobs];
        return jsonResponse(createdJob, 201);
      }
      if (url === "/api/jobs/job-1" && init?.method === "DELETE") {
        savedJobs = savedJobs.filter((j) => j.id !== "job-1");
        return jsonResponse({ deleted: true, id: "job-1" });
      }
      if (url === "/api/jobs/rank" && init?.method === "POST") {
        return jsonResponse({
          total_jobs_ranked: 2,
          results: [
            {
              job: initialJob,
              match: {
                match_score: 48.0,
                skill_score: 40.0,
                embedding_score: 60.0,
                matched_skills: ["TypeScript"],
                missing_skills: ["React"],
                supporting_lines: { TypeScript: ["Typed API client in TypeScript."] },
                suggestions: null,
                missing_skill_guidance: null,
                suggestions_provider: null,
                discarded_suggestions_count: 0,
              },
            },
            {
              job: createdJob,
              match: {
                match_score: 91.0,
                skill_score: 100.0,
                embedding_score: 77.5,
                matched_skills: ["Python", "PostgreSQL"],
                missing_skills: [],
                supporting_lines: {
                  Python: ["Led Python API rewrite."],
                  PostgreSQL: ["Operated PostgreSQL clusters."],
                },
                suggestions: null,
                missing_skill_guidance: null,
                suggestions_provider: null,
                discarded_suggestions_count: 0,
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${url} (${init?.method ?? "GET"})`);
    });

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /Saved Jobs & Rank/i }));

    expect(await screen.findByText("Frontend Engineer")).toBeInTheDocument();
    expect(screen.getByText("1 / 20 saved")).toBeInTheDocument();

    // Save a new job
    await user.type(screen.getByLabelText(/Job title/i), "Backend Python Engineer");
    await user.type(
      screen.getByRole("textbox", { name: /Job description to save/i }),
      "FastAPI, Python, PostgreSQL backend APIs.",
    );
    await user.click(screen.getByRole("button", { name: /Save Job/i }));

    expect(await screen.findByText("Backend Python Engineer")).toBeInTheDocument();
    expect(screen.getByText("2 / 20 saved")).toBeInTheDocument();
    expect(screen.getByText(/2 chunks/i)).toBeInTheDocument();

    // Rank saved jobs (intentionally returned unsorted from mock to verify score sorting)
    await user.upload(screen.getByLabelText(/Resume for ranking/i), makePdfFile());
    await user.click(screen.getByRole("button", { name: /Rank Saved Jobs/i }));

    const rankedSection = await screen.findByRole("region", { name: /Ranked Job Results/i });
    const cards = within(rankedSection).getAllByRole("article");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("aria-label", "Rank #1: Backend Python Engineer");
    expect(within(cards[0]).getByText("#1")).toBeInTheDocument();
    expect(within(cards[0]).getByText("91")).toBeInTheDocument();
    expect(cards[1]).toHaveAttribute("aria-label", "Rank #2: Frontend Engineer");
    expect(within(cards[1]).getByText("#2")).toBeInTheDocument();
    expect(within(cards[1]).getByText("48")).toBeInTheDocument();
    expect(screen.queryByText(/\/\/ sample ranking/i)).not.toBeInTheDocument();

    // Delete a job
    await user.click(screen.getByRole("button", { name: /Delete Frontend Engineer/i }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Delete Frontend Engineer/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText("1 / 20 saved")).toBeInTheDocument();
  });

  it("displays clear error banner when backend returns HTTP 429 or 400 detail", async () => {
    let callCount = 0;
    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") {
        callCount += 1;
        if (callCount === 1) {
          return jsonResponse({ detail: "Rate limit exceeded. Please wait before retrying." }, 429);
        }
        return jsonResponse({ detail: "Resume PDF contains no readable text." }, 400);
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Python engineer role.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Rate limit exceeded. Please wait before retrying.",
    );

    await user.click(screen.getByRole("button", { name: /Run match/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Resume PDF contains no readable text.",
    );
  });

  it("shows suggestions_notice status while keeping full match results and guidance visible", async () => {
    const noticeText = "AI suggestions are temporarily unavailable; showing your match results above.";
    const matchWithNotice: MatchResponse = {
      match_score: 72.0,
      skill_score: 60.0,
      embedding_score: 90.0,
      matched_skills: ["Python"],
      missing_skills: ["Kubernetes"],
      supporting_lines: {
        Python: ["Built FastAPI services in Python for customer analytics."],
      },
      suggestions: null,
      suggestions_notice: noticeText,
      missing_skill_guidance: [
        {
          skill: "Kubernetes",
          message: "Kubernetes: add this only if you have used it.",
        },
      ],
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchWithNotice, 200);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    await user.click(
      screen.getByRole("checkbox", {
        name: /Include LLM suggestions/i,
      }),
    );
    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(
      screen.getByRole("textbox", { name: /Job description/i }),
      "Need Python and Kubernetes.",
    );
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(noticeText);

    expect(screen.getByRole("progressbar", { name: /Match Score/i })).toHaveAttribute(
      "aria-valuenow",
      "72",
    );
    expect(screen.getByText("72")).toBeInTheDocument();
    expect(screen.getByText("skill_overlap: 60")).toBeInTheDocument();
    expect(screen.getByText("embedding_similarity: 90")).toBeInTheDocument();

    const matchedSection = screen.getByRole("region", { name: /Matched Skills/i });
    expect(within(matchedSection).getByText("Python")).toBeInTheDocument();
    expect(
      within(matchedSection).getByText("Built FastAPI services in Python for customer analytics."),
    ).toBeInTheDocument();

    const missingSection = screen.getByRole("region", { name: /Missing Skills/i });
    expect(within(missingSection).getByText("Kubernetes")).toBeInTheDocument();
    expect(
      screen.getAllByText("Add these only if you have used them."),
    ).toHaveLength(1);
  });

  it("passes an AbortSignal in matchResume when includeSuggestions is true", async () => {
    const matchPayload: MatchResponse = {
      match_score: 50.0,
      skill_score: 50.0,
      embedding_score: 50.0,
      matched_skills: [],
      missing_skills: [],
      supporting_lines: {},
      suggestions: null,
      missing_skill_guidance: null,
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(matchPayload));

    await matchResume({
      resume: makePdfFile(),
      jobDescription: "Python developer",
      skillWeight: 0.6,
      includeSuggestions: true,
      llmConsent: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("defaults to dark theme even when prefers-color-scheme is light", () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DEFAULT_HEALTH));
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-color-scheme: light)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    render(<App />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();
  });

  it("applies saved light theme via inline head script before React loads and falls back to dark if localStorage throws", () => {
    const inlineScript = extractInlineThemeScript();
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.style.colorScheme = "";

    new Function(inlineScript)();

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");

    fetchMock.mockResolvedValueOnce(jsonResponse(DEFAULT_HEALTH));
    render(<App />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeInTheDocument();

    // Verify inline script safely falls back to dark if localStorage.getItem throws
    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.style.colorScheme = "";

    expect(() => new Function(inlineScript)()).not.toThrow();
    expect(getItemSpy).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("persists theme toggle across remounts and handles localStorage.setItem errors gracefully", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeInTheDocument();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    unmount();
    render(<App />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeInTheDocument();

    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("Quota exceeded");
    });
    await expect(
      user.click(screen.getByRole("button", { name: "Switch to dark theme" })),
    ).resolves.toBeUndefined();
    expect(setItemSpy).toHaveBeenCalledWith(THEME_STORAGE_KEY, "dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("renders footer session ID and credit link on Match, Result, and Saved jobs views", async () => {
    const matchPayload: MatchResponse = {
      match_score: 65,
      skill_score: 60,
      embedding_score: 72.5,
      matched_skills: ["Python"],
      missing_skills: [],
      supporting_lines: { Python: ["Built Python APIs."] },
      suggestions: null,
      missing_skill_guidance: null,
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchPayload);
      if (input === "/api/jobs") {
        return jsonResponse({ jobs: [], count: 0, max_jobs_per_session: 20 });
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    const storedId = localStorage.getItem(SESSION_STORAGE_KEY)!;
    expect(storedId).toMatch(SESSION_ID_REGEX);

    // Match view footer
    assertFooter(storedId);

    // Result view footer
    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Python role.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));
    expect(await screen.findByRole("button", { name: /Back to matching/i })).toBeInTheDocument();
    assertFooter(storedId);

    // Saved jobs view footer
    await user.click(screen.getByRole("button", { name: /Saved Jobs & Rank/i }));
    expect(await screen.findByRole("heading", { name: "Saved jobs" })).toBeInTheDocument();
    assertFooter(storedId);
  });

  it("renders 20-segment score bar, N/A embedding similarity, and zero missing skills state", async () => {
    const score = 62.5;
    const matchPayload: MatchResponse = {
      match_score: score,
      skill_score: 62.5,
      embedding_score: null,
      matched_skills: ["Python"],
      missing_skills: [],
      supporting_lines: { Python: ["Built Python backend services."] },
      suggestions: null,
      missing_skill_guidance: null,
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input) => {
      if (input === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (input === "/api/match") return jsonResponse(matchPayload);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });

    const user = userEvent.setup();
    render(<App />);

    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile());
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Python backend.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    const progressbar = await screen.findByRole("progressbar", { name: /Match Score/i });
    const segments = progressbar.querySelectorAll("[data-filled]");
    expect(segments).toHaveLength(20);
    const filled = progressbar.querySelectorAll('[data-filled="true"]');
    expect(filled).toHaveLength(Math.round(score / 5));

    expect(screen.getByText("embedding_similarity: N/A")).toBeInTheDocument();
    expect(screen.getByText("No missing skills found")).toBeInTheDocument();
    expect(
      screen.queryByText("Add these only if you have used them."),
    ).not.toBeInTheDocument();
  });

  it("shows rank score tones, expandable details, and keeps PDF selected on Back to matching", async () => {
    const jobHigh: JobResponse = {
      id: "job-high",
      title: "Backend Intern",
      description: "Python and PostgreSQL.",
      chunk_count: 1,
      created_at: "2026-12-26T00:00:00Z",
    };
    const jobMid: JobResponse = {
      id: "job-mid",
      title: "Full-Stack Intern",
      description: "TypeScript and React.",
      chunk_count: 1,
      created_at: "2026-12-26T00:00:00Z",
    };
    const jobLow: JobResponse = {
      id: "job-low",
      title: "DevOps Trainee",
      description: "Docker and Kubernetes.",
      chunk_count: 1,
      created_at: "2026-12-26T00:00:00Z",
    };

    const singleMatch: MatchResponse = {
      match_score: 70,
      skill_score: 70,
      embedding_score: 70,
      matched_skills: ["Python"],
      missing_skills: ["AWS"],
      supporting_lines: { Python: ["Wrote Python services."] },
      suggestions: null,
      missing_skill_guidance: null,
      suggestions_provider: null,
      discarded_suggestions_count: 0,
    };

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/health") return jsonResponse(DEFAULT_HEALTH);
      if (url === "/api/match") return jsonResponse(singleMatch);
      if (url === "/api/jobs" && (!init?.method || init.method === "GET")) {
        return jsonResponse({
          jobs: [jobHigh, jobMid, jobLow],
          count: 3,
          max_jobs_per_session: 20,
        });
      }
      if (url === "/api/jobs/rank" && init?.method === "POST") {
        return jsonResponse({
          total_jobs_ranked: 3,
          results: [
            {
              job: jobLow,
              match: {
                match_score: 38,
                skill_score: 30,
                embedding_score: 50,
                matched_skills: [],
                missing_skills: ["Docker", "Kubernetes"],
                supporting_lines: {},
                suggestions: null,
                missing_skill_guidance: null,
                suggestions_provider: null,
                discarded_suggestions_count: 0,
              },
            },
            {
              job: jobHigh,
              match: {
                match_score: 66,
                skill_score: 70,
                embedding_score: 60,
                matched_skills: ["Python"],
                missing_skills: ["AWS"],
                supporting_lines: { Python: ["Built FastAPI app in Python."] },
                suggestions: null,
                missing_skill_guidance: null,
                suggestions_provider: null,
                discarded_suggestions_count: 0,
              },
            },
            {
              job: jobMid,
              match: {
                match_score: 52,
                skill_score: 50,
                embedding_score: 55,
                matched_skills: ["TypeScript"],
                missing_skills: ["React"],
                supporting_lines: { TypeScript: ["Wrote strict TypeScript."] },
                suggestions: null,
                missing_skill_guidance: null,
                suggestions_provider: null,
                discarded_suggestions_count: 0,
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const user = userEvent.setup();
    render(<App />);

    // Match, go back to matching, and re-submit without re-choosing PDF
    await user.upload(screen.getByLabelText(/Resume PDF/i), makePdfFile("my-cv.pdf"));
    await user.type(screen.getByRole("textbox", { name: /Job description/i }), "Python and AWS.");
    await user.click(screen.getByRole("button", { name: /Run match/i }));

    expect(await screen.findByRole("button", { name: /Back to matching/i })).toBeInTheDocument();
    expect(screen.queryByText(/\/\/ sample result/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Back to matching/i }));
    expect(screen.getByText("my-cv.pdf")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Run match/i }));
    await waitFor(() => {
      const matchCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/match");
      expect(matchCalls).toHaveLength(2);
    });

    // Saved jobs ranking tones & expandable details
    await user.click(screen.getByRole("button", { name: /Saved Jobs & Rank/i }));
    expect(await screen.findByText("Backend Intern")).toBeInTheDocument();

    await user.upload(screen.getByLabelText(/Resume for ranking/i), makePdfFile("my-cv.pdf"));
    await user.click(screen.getByRole("button", { name: /Rank Saved Jobs/i }));

    const rankedSection = await screen.findByRole("region", { name: /Ranked Job Results/i });
    const cards = within(rankedSection).getAllByRole("article");
    expect(cards).toHaveLength(3);

    const highScore = within(cards[0]).getByText("66");
    expect(highScore).toHaveAttribute("data-score-tone", "high");
    expect(highScore).toHaveClass("rank-score-high");

    const midScore = within(cards[1]).getByText("52");
    expect(midScore).toHaveAttribute("data-score-tone", "mid");
    expect(midScore).toHaveClass("rank-score-mid");

    const lowScore = within(cards[2]).getByText("38");
    expect(lowScore).toHaveAttribute("data-score-tone", "low");
    expect(lowScore).toHaveClass("rank-score-low");

    expect(screen.queryByText(/\/\/ sample ranking/i)).not.toBeInTheDocument();

    // Expand details on first card
    const detailsBtn = within(cards[0]).getByRole("button", { name: "Details" });
    expect(detailsBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(detailsBtn);
    expect(within(cards[0]).getByRole("button", { name: "Hide" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(within(cards[0]).getByText("Built FastAPI app in Python.")).toBeInTheDocument();
  });

  it("displays 'Resume Scorer' branding in the header and index.html title", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DEFAULT_HEALTH));
    render(<App />);

    const header = screen.getByRole("banner");
    expect(within(header).getByText("Resume Scorer")).toBeInTheDocument();
    expect(within(header).queryByText(/resume_matcher/i)).not.toBeInTheDocument();
    expect(within(header).queryByText(/Resume Matcher/i)).not.toBeInTheDocument();
    expect(within(header).queryByText(/Resume & Job Matcher/i)).not.toBeInTheDocument();

    const indexHtml: string = readFileSync("index.html", "utf8");
    expect(indexHtml).toContain("<title>Resume Scorer</title>");

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/health",
        expect.objectContaining({ method: "GET" }),
      );
    });
  });
});
