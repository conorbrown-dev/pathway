import { useEffect, useRef, useState } from "react";
import type { LiveDiagnostic } from "./liveDiagnostics";

export { markerRanges, problemCount, type LiveDiagnostic } from "./liveDiagnostics";

export type LiveCheckState =
  | { status: "off" }
  | { status: "waiting" }
  | { status: "checking" }
  | { status: "done"; diagnostics: LiveDiagnostic[]; message: string | null; stale: boolean }
  | { status: "paused"; reason: string };

type CheckResponse = { supported: boolean; compiled: boolean | null; diagnostics: LiveDiagnostic[]; message: string | null };

/** How long typing has to pause before the code is checked. Each check starts a sandbox. */
export const LIVE_CHECK_DELAY_MS = 1200;
const PAUSE_AFTER_FAILURE_MS = 30_000;
const PAUSE_AFTER_RATE_LIMIT_MS = 60_000;

// Sign-in is per account, not per lesson: once a guest is told to sign in, don't ask again.
let signInNeeded = false;

/**
 * Compiles the learner's code against the exercise's checks after each pause in typing, and keeps
 * at most one check in flight: typing again cancels the one running. The untouched starter code
 * isn't checked, and nothing runs until the learner edits.
 */
export function useLiveCheck({
  enabled,
  url,
  lessonSlug,
  code,
  headers,
  signedIn,
}: {
  enabled: boolean;
  url: string;
  lessonSlug: string;
  code: string;
  headers: () => Record<string, string>;
  signedIn: boolean;
}): LiveCheckState {
  const [state, setState] = useState<LiveCheckState>({ status: enabled ? "waiting" : "off" });
  const startCode = useRef<string | null>(null);
  const checked = useRef<string | null>(null);
  const pausedUntil = useRef(0);
  const unsupported = useRef(false);
  const headersRef = useRef(headers);
  headersRef.current = headers;

  // A new lesson starts over; the code it opens with is its starting point.
  useEffect(() => {
    startCode.current = code;
    checked.current = null;
    unsupported.current = false;
    pausedUntil.current = 0;
    setState({ status: enabled ? "waiting" : "off" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonSlug, enabled]);

  useEffect(() => {
    if (signedIn) signInNeeded = false;
  }, [signedIn]);

  useEffect(() => {
    if (!enabled || unsupported.current) return;
    if (signInNeeded && !signedIn) {
      setState({ status: "paused", reason: "Sign in to see compiler errors as you type." });
      return;
    }
    if (code === checked.current) return;
    if (code === startCode.current || !code.trim()) {
      setState({ status: "waiting" });
      return;
    }
    // Mark the last result as out of date while the learner types; its markers stay until the next one.
    setState((current) => (current.status === "done" ? { ...current, stale: true } : current.status === "paused" ? current : { status: "waiting" }));
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (Date.now() < pausedUntil.current) return;
      setState((current) => (current.status === "done" ? current : { status: "checking" }));
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: headersRef.current(),
          body: JSON.stringify({ lessonSlug, code }),
          signal: controller.signal,
        });
        if (response.status === 401) {
          signInNeeded = true;
          setState({ status: "paused", reason: "Sign in to see compiler errors as you type." });
          return;
        }
        if (response.status === 429) {
          pausedUntil.current = Date.now() + PAUSE_AFTER_RATE_LIMIT_MS;
          setState({ status: "paused", reason: "Compiler checks are paused for a minute. Run tests still works." });
          return;
        }
        if (!response.ok) throw Error(String(response.status));
        const result: CheckResponse = await response.json();
        if (!result.supported) {
          unsupported.current = true;
          setState({ status: "off" });
          return;
        }
        checked.current = code;
        setState({ status: "done", diagnostics: result.diagnostics ?? [], message: result.message, stale: false });
      } catch {
        if (controller.signal.aborted) return;
        pausedUntil.current = Date.now() + PAUSE_AFTER_FAILURE_MS;
        setState({ status: "paused", reason: "Compiler checks are unavailable right now. Run tests still works." });
      }
    }, LIVE_CHECK_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [code, enabled, lessonSlug, url, signedIn]);

  return state;
}
