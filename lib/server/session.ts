import "server-only";

import { randomUUID } from "node:crypto";

export const ANALYSIS_SESSION_COOKIE = "analysis_session_id";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SessionCookieOptions = {
  secure?: boolean;
  maxAgeSeconds?: number;
};

export type SessionResolution = {
  sessionId: string;
  isNew: boolean;
  cookie: {
    name: string;
    value: string;
    options: {
      httpOnly: true;
      sameSite: "lax";
      secure: boolean;
      path: "/";
      maxAge: number;
    };
  } | null;
};

export function isValidSessionId(value: string): boolean {
  return UUID_RE.test(value);
}

export function resolveAnalysisSession(
  cookieValue: string | undefined | null,
  options: SessionCookieOptions = {},
): SessionResolution {
  if (cookieValue && isValidSessionId(cookieValue)) {
    return { sessionId: cookieValue, isNew: false, cookie: null };
  }

  const sessionId = randomUUID();
  const secure = options.secure ?? process.env.NODE_ENV === "production";
  const maxAge = options.maxAgeSeconds ?? 60 * 60 * 24 * 30;

  return {
    sessionId,
    isNew: true,
    cookie: {
      name: ANALYSIS_SESSION_COOKIE,
      value: sessionId,
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge,
      },
    },
  };
}

export function readSessionIdFromCookieHeader(
  cookieHeader: string | null | undefined,
): string | null {
  if (!cookieHeader) return null;
  const pair = cookieHeader.split(";").map((part) => part.trim()).find((part) =>
    part.startsWith(ANALYSIS_SESSION_COOKIE + "="),
  );
  if (!pair) return null;
  const value = pair.slice(ANALYSIS_SESSION_COOKIE.length + 1);
  return isValidSessionId(value) ? value : null;
}

