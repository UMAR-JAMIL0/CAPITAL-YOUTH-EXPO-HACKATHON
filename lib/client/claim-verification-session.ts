import {
  claimVerificationResultSchema,
  type ClaimVerificationResult,
} from "../contracts/claim-verification.ts";

export type ClaimVerificationSnapshot = {
  reportId: string;
  url: string;
  result: ClaimVerificationResult;
};

const STORAGE_KEY = "x-integrity.claim-verification.last-result.v1";

export function readClaimVerificationSnapshot(): ClaimVerificationSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ClaimVerificationSnapshot>;
    const parsedResult = claimVerificationResultSchema.safeParse(value.result);
    if (typeof value.reportId !== "string" || !value.reportId || typeof value.url !== "string" || !parsedResult.success) return null;
    return { reportId: value.reportId, url: value.url, result: parsedResult.data };
  } catch {
    return null;
  }
}

export function saveClaimVerificationSnapshot(snapshot: ClaimVerificationSnapshot): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearClaimVerificationSnapshot(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Clearing the visible result still works when storage is unavailable.
  }
}
