export const TOTAL_SEGMENTS = 20;

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "N/A";
  }
  return String(Number(value.toFixed(1)));
}

export function getFilledSegmentCount(score: number): number {
  return Math.max(0, Math.min(TOTAL_SEGMENTS, Math.round(score / 5)));
}

export function getRankScoreTone(score: number): "high" | "mid" | "low" {
  if (score >= 65) {
    return "high";
  }
  if (score >= 45) {
    return "mid";
  }
  return "low";
}

export interface ScoreBarProps {
  score: number;
}

export function ScoreBar({ score }: ScoreBarProps) {
  const clamped = Math.max(0, Math.min(100, score));
  const filledCount = getFilledSegmentCount(score);

  return (
    <div
      className="score-segments"
      role="progressbar"
      aria-label="Match Score"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      {Array.from({ length: TOTAL_SEGMENTS }, (_, idx) => {
        const filled = idx < filledCount;
        return (
          <div
            key={idx}
            className={`score-seg${filled ? " score-seg-filled" : ""}`}
            data-filled={filled ? "true" : "false"}
          />
        );
      })}
    </div>
  );
}
