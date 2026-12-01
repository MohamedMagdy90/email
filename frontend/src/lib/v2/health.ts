// Service health (backend/src/v2/health): every outside service the agent
// depends on, whether it works right now, credits left, the last error word for
// word, and the problems that stop leads or sending.
//
// One shared store, polled once a minute while the app is open: the Dashboard,
// the app-wide problem bar and the Agent → Connections cards all read it, so
// they can never disagree.
import { useEffect, useState } from "react";
import { req } from "../api";
import { j } from "./core";

export type ServiceId = "instantly" | "no2bounce" | "anymail" | "anymail_cap" | "gemini" | "gemini_search" | "groq" | "openrouter" | "web" | "mail_accounts";
export type ErrorKind = "credits" | "key" | "plan" | "quota" | "rate" | "down" | "other";
export type ServiceStatus = "ok" | "degraded" | "down" | "off" | "unknown";
export type ServiceTone = "good" | "warn" | "bad" | "muted";

export interface ServiceCredits {
  left: number | null;
  unit: "credits" | "USD" | "requests";
  /** "312 credits left on the Anymail Finder account" */
  label: string;
  low: boolean;
  checkedAt: string;
}

export interface ServiceView {
  id: ServiceId;
  label: string;
  role: string;
  configured: boolean;
  status: ServiceStatus;
  /** In context: a provider down while another AI does the work is "warn". */
  tone: ServiceTone;
  kind: ErrorKind | null;
  /** "Working", "Out of credits", "Key rejected" … */
  headline: string;
  /** What the service answered, word for word. */
  message: string | null;
  advice: string | null;
  fallback: string | null;
  since: string | null;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  fails: number;
  credits: ServiceCredits | null;
  usage: { calls: number; errors: number; units: number; monthUnits: number };
  /** Paid-per-use services (No2Bounce, Anymail Finder): credits spent and the pace. */
  spend: ServiceSpend | null;
  impact: { count: number; text: string } | null;
  console: { url: string; label: string } | null;
}
export interface ServiceSpend {
  /** What one credit buys: ["address check", "address checks"]. */
  what: [string, string];
  today: number;
  week: number;
  month: number;
  /** Last 14 days, oldest first (UTC days). */
  days: { day: string; units: number }[];
  lastAt: string | null;
  /** A credit spent in the last 15 minutes. */
  active: boolean;
  /** Average per day over the last 7 days. */
  perDay: number;
  /** Credits left ÷ the 7-day pace. */
  daysLeft: number | null;
}

export interface ServiceProblem {
  id: string;
  service: string;
  label: string;
  tone: "bad" | "warn";
  title: string;
  body: string;
  since: string | null;
  count?: number;
}

export interface HealthView {
  generatedAt: string;
  services: ServiceView[];
  problems: ServiceProblem[];
  worst: "bad" | "warn" | null;
}

export const healthApi = {
  view: () => req<HealthView>("/api/v2/health"),
  check: () => req<HealthView>("/api/v2/health/check", j({})),
  retry: (id: string) => req<{ released: number; view: HealthView }>(`/api/v2/health/${encodeURIComponent(id)}/retry`, j({})),
};

/* ------------------------------- shared store ------------------------------- */

let current: HealthView | null = null;
let loading: Promise<HealthView | null> | null = null;
const subs = new Set<(v: HealthView | null) => void>();

function publish(v: HealthView | null) {
  current = v;
  for (const fn of subs) fn(v);
}

/** Fetch now (deduplicated); every subscriber gets the result. */
export function refreshHealth(): Promise<HealthView | null> {
  if (!loading) {
    loading = healthApi
      .view()
      .then((v) => {
        publish(v);
        return v;
      })
      .catch(() => current)
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** Use a fresh view from a check / retry without another request. */
export const setHealth = (v: HealthView) => publish(v);

let timer: ReturnType<typeof setInterval> | null = null;
function ensurePolling() {
  if (timer) return;
  timer = setInterval(() => {
    if (!document.hidden && subs.size) refreshHealth();
  }, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && subs.size) refreshHealth();
  });
}

/** The current health view; refreshed every minute while anything shows it. */
export function useHealth(): HealthView | null {
  const [v, setV] = useState<HealthView | null>(current);
  useEffect(() => {
    subs.add(setV);
    ensurePolling();
    if (!current || Date.now() - Date.parse(current.generatedAt) > 30_000) refreshHealth();
    else setV(current);
    return () => {
      subs.delete(setV);
    };
  }, []);
  return v;
}

/** Scroll the Dashboard's Services card to one service (from a Needs-you card or the problem bar). */
export const SERVICE_FOCUS_EVENT = "dna-focus-service";
export function focusService(id: string) {
  try {
    sessionStorage.setItem("dnaFocusService", id);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent(SERVICE_FOCUS_EVENT, { detail: id }));
}
