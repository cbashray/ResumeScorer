import type { MatchResponse } from "../types";

export interface MatchBreakdownProps {
  result: MatchResponse;
}

export function MatchBreakdown({ result }: MatchBreakdownProps) {
  const suggestionsNotice = result.suggestions_notice?.trim()
    ? result.suggestions_notice
    : null;
  const showSuggestions =
    Array.isArray(result.suggestions) ||
    suggestionsNotice !== null ||
    result.discarded_suggestions_count > 0;

  return (
    <>
      <div className="breakdown-grid">
        <section className="panel panel-matched" aria-label="Matched Skills">
          <h2 className="panel-heading panel-heading-matched">
            [+] Matched skills ({result.matched_skills.length})
          </h2>
          {result.matched_skills.length === 0 ? (
            <p className="panel-empty">No direct skill overlap detected.</p>
          ) : (
            result.matched_skills.map((skill) => {
              const lines = result.supporting_lines[skill] ?? [];
              return (
                <div key={skill} className="skill-card">
                  <span className="skill-name">{skill}</span>
                  {lines.map((line, idx) => (
                    <span key={idx} className="skill-line">
                      {line}
                    </span>
                  ))}
                </div>
              );
            })
          )}
        </section>

        <section className="panel panel-missing" aria-label="Missing Skills">
          <h2 className="panel-heading panel-heading-missing">
            [-] Missing skills ({result.missing_skills.length})
          </h2>
          {result.missing_skills.length === 0 ? (
            <p className="panel-empty">No missing skills found</p>
          ) : (
            <>
              {result.missing_skills.map((skill) => (
                <div key={skill} className="missing-card">
                  {skill}
                </div>
              ))}
              <p className="missing-note">
                Add these only if you have used them.
              </p>
            </>
          )}
        </section>
      </div>

      {showSuggestions && (
        <section className="panel panel-suggestions" aria-label="Suggestions">
          <div className="panel-heading-row">
            <h2 className="panel-heading panel-heading-info">[i] Suggestions</h2>
            {result.suggestions_provider && (
              <span className="provider-tag">
                Provider: {result.suggestions_provider}
              </span>
            )}
          </div>

          {suggestionsNotice && (
            <div className="alert alert-info" role="status">
              {suggestionsNotice}
            </div>
          )}

          {Array.isArray(result.suggestions) && result.suggestions.length > 0 ? (
            <ol className="suggestions-list">
              {result.suggestions.map((item, idx) => (
                <li key={idx} className="suggestion-item">
                  <p className="suggestion-text">
                    <span className="suggestion-num">{idx + 1}.</span> {item.suggestion}
                  </p>
                  <span className="suggestion-cite">
                    From your resume: {item.cited_line}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            !suggestionsNotice && (
              <p className="panel-empty">No wording changes suggested.</p>
            )
          )}

          {result.discarded_suggestions_count > 0 && (
            <p className="discarded-note">
              {result.discarded_suggestions_count}{" "}
              {result.discarded_suggestions_count === 1
                ? "suggestion was"
                : "suggestions were"}{" "}
              discarded because the citation did not match your resume verbatim.
            </p>
          )}
        </section>
      )}
    </>
  );
}
