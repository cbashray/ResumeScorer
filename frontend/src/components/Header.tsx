import type { Theme } from "../theme";
import { MoonIcon, SunIcon, TerminalLogoIcon } from "./Icons";

export interface HeaderProps {
  activeTab: "single" | "saved";
  onSelectTab: (tab: "single" | "saved") => void;
  theme: Theme;
  onToggleTheme: () => void;
}

export function Header({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
}: HeaderProps) {
  return (
    <header className="site-header">
      <div className="brand">
        <TerminalLogoIcon />
        <span className="brand-name">Resume Scorer</span>
      </div>
      <div className="header-controls">
        <nav className="tab-nav" aria-label="Primary">
          <button
            type="button"
            className={`tab-button${activeTab === "single" ? " active" : ""}`}
            aria-current={activeTab === "single" ? "page" : undefined}
            onClick={() => onSelectTab("single")}
          >
            Match Single Job
          </button>
          <button
            type="button"
            className={`tab-button${activeTab === "saved" ? " active" : ""}`}
            aria-current={activeTab === "saved" ? "page" : undefined}
            onClick={() => onSelectTab("saved")}
          >
            Saved Jobs &amp; Rank
          </button>
        </nav>
        <button
          type="button"
          className="theme-toggle"
          aria-label={
            theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
          }
          onClick={onToggleTheme}
        >
          {theme === "dark" ? (
            <>
              <SunIcon />
              <span>Light</span>
            </>
          ) : (
            <>
              <MoonIcon />
              <span>Dark</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
