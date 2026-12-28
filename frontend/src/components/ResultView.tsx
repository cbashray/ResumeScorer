import type { MatchResponse } from "../types";
import { MatchBreakdown } from "./MatchBreakdown";
import { ScoreBar, formatScore } from "./ScoreBar";

export interface ResultViewProps {
  result: MatchResponse;
  onBack: () => void;
}

export function ResultView({ result, onBack }: ResultViewProps) {
  return (
    <div className="result-screen">
      <div className="result-topbar">
        <button type="button" className="btn-back" onClick={onBack}>
          Back to matching
        </button>
      </div>

      <section className="score-card" aria-label="Match Summary">
        <div className="score-hero">
          <span className="score-big">{formatScore(result.match_score)}</span>
          <span className="score-out-of">/ 100</span>
        </div>

        <div className="score-details">
          <h1 className="result-heading">Match score</h1>
          <ScoreBar score={result.match_score} />
          <div className="score-metrics-row">
            <span>skill_overlap: {formatScore(result.skill_score)}</span>
            <span className="metric-info">
              embedding_similarity: {formatScore(result.embedding_score)}
            </span>
          </div>
        </div>
      </section>

      <MatchBreakdown result={result} />
    </div>
  );
}
