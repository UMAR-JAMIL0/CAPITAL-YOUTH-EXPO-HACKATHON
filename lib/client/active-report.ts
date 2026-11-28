export type ActiveReport = {
  reportId: string;
  url: string;
  inputType: "post" | "profile";
};

const ACTIVE_REPORT_KEY = "x-integrity.active-report.v1";

export function rememberActiveReport(report: ActiveReport): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ACTIVE_REPORT_KEY, JSON.stringify(report));
  } catch {
    // Report navigation still works when browser storage is disabled.
  }
}

export function forgetActiveReport(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ACTIVE_REPORT_KEY);
  } catch {
    // A stale stored report should not block starting a new investigation.
  }
}

export function readActiveReport(): ActiveReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_REPORT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ActiveReport>;
    if (typeof value.reportId !== "string" || typeof value.url !== "string") return null;
    if (value.inputType !== "post" && value.inputType !== "profile") return null;
    return { reportId: value.reportId, url: value.url, inputType: value.inputType };
  } catch {
    return null;
  }
}

export function sameReportUrl(left: string, right: string): boolean {
  try {
    const normalize = (value: string) => {
      const url = new URL(value);
      const host = url.hostname.toLowerCase().replace(/^www\./, "").replace("twitter.com", "x.com");
      return `${host}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
    };
    return normalize(left) === normalize(right);
  } catch {
    return left.trim() === right.trim();
  }
}
