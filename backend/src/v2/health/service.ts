// Service health: every outside service the agent depends on, whether it is
// working right now, what it says when it isn't, and credits left where the
// service tells us.
//
// The real calls report here (llm.ts, instantly.ts, verify.ts, finder.ts and the
// free web search), so a problem shows up the moment it happens: an answer like
// No2Bounce's "You don't have enough credit" is recorded as "out of credits" on
// the first failed check, not discovered days later in a lead's notes.
//
//   noteOk(id)              a call worked
//   noteError(id, err)      a call failed: classified (credits / key / plan /
//                           quota / rate / down / other) and kept until a call works
//   noteUnits(id, n)        credits spent (No2Bounce: 1 per check submitted)
//   probeAll()              free checks (key valid, credits left) every 30 min
//   healthView()            every service + the problems that stop leads or sending
//
// Credits, a rejected key, a plan limit or a daily quota block at once. A
// timeout or a 5xx is only "degraded" until it lasts (5 failures in a row or
// 30 minutes), so a passing hiccup never raises an alarm.
import { getSetting, q, setSetting } from "../../db";
import { logEvent, parseJson, todayUtc } from "../events";

export type ServiceId = "gemini" | "gemini_search" | "groq" | "openrouter" | "instantly" | "no2bounce" | "anymail" | "web";
export type ErrorKind = "credits" | "key" | "plan" | "quota" | "rate" | "down" | "other";
export type ServiceStatus = "ok" | "degraded" | "down" | "off" | "unknown";
export type Tone = "good" | "warn" | "bad" | "muted";

export const SERVICE_IDS: ServiceId[] = ["instantly", "no2bounce", "anymail", "gemini", "gemini_search", "groq", "openrouter", "web"];

interface Meta {
  label: string;
  /** What the agent uses it for, in one line. */
  role: string;
  /** Where to fix it (top up, billing, keys). */
  console: { url: string; label: string } | null;
}

export const SERVICES: Record<ServiceId, Meta> = {
  instantly: { label: "Instantly", role: "Sends the campaign emails, warms the mailboxes and brings replies into the Inbox.", console: { url: "https://app.instantly.ai/app/settings/billing", label: "Instantly billing" } },
  no2bounce: { label: "No2Bounce", role: "Checks guessed addresses before anything is sent to them.", console: { url: "https://app.no2bounce.com/subscriptions", label: "No2Bounce credits" } },
  anymail: { label: "Anymail Finder", role: "Finds decision makers and their addresses when the website names nobody.", console: { url: "https://app.anymailfinder.com/billing", label: "Anymail Finder billing" } },
  gemini: { label: "Gemini", role: "Researches companies, scores them and writes the emails.", console: { url: "https://aistudio.google.com/usage", label: "Google AI Studio" } },
  gemini_search: { label: "Google Search (Gemini)", role: "Finds new companies and decision makers.", console: { url: "https://aistudio.google.com/api-keys", label: "Google AI Studio" } },
  groq: { label: "Groq", role: "Reads replies and stands in when Gemini can't answer.", console: { url: "https://console.groq.com/settings/limits", label: "Groq limits" } },
  openrouter: { label: "OpenRouter", role: "Last-resort AI when Gemini and Groq both fail.", console: { url: "https://openrouter.ai/settings/credits", label: "OpenRouter credits" } },
  web: { label: "Free web search", role: "Finds companies when Google Search through Gemini is off.", console: null },
};

const AI: ServiceId[] = ["gemini", "groq", "openrouter"];
const BLOCKING_NOW: ErrorKind[] = ["credits", "key", "plan", "quota"];
const SUSTAINED_FAILS = 5;
const SUSTAINED_MS = 30 * 60_000;
const OK_WRITE_EVERY_MS = 5 * 60_000;
const ALERTED_KEY = "health_alerted";

const nowIso = () => new Date().toISOString();
const oneLine = (s: unknown, n = 300) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const plural = (n: number, w: string, many = `${w}s`) => `${n.toLocaleString()} ${n === 1 ? w : many}`;
type Row = Record<string, any>;

export interface Credits {
  /** Credits (or dollars) left, when the service tells us. */
  left: number | null;
  unit: "credits" | "USD" | "requests";
  /** Plain words for the UI: "312 credits left on the account". */
  label: string;
  low: boolean;
  checkedAt: string;
}

/* -------------------------------- schema -------------------------------- */

let ready: Promise<void> | null = null;
export function ensureHealthTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await q(`CREATE TABLE IF NOT EXISTS service_health (
        service TEXT PRIMARY KEY,
        state TEXT NOT NULL DEFAULT 'unknown',
        kind TEXT,
        message TEXT,
        status INTEGER,
        since TEXT,
        last_error_at TEXT,
        last_ok_at TEXT,
        fails INTEGER NOT NULL DEFAULT 0,
        credits_json TEXT,
        updated_at TEXT
      )`);
      await q(`CREATE TABLE IF NOT EXISTS service_usage (
        service TEXT NOT NULL,
        day TEXT NOT NULL,
        calls INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0,
        units INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (service, day)
      )`);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/* ---------------------------- classification ---------------------------- */

/** What kind of failure this is, from the HTTP status and the service's own words. */
export function classifyError(status: number | undefined, message: string): ErrorKind {
  const s = Number(status) || 0;
  const m = String(message || "").toLowerCase();
  if (s === 402 || /enough credit|insufficient (credit|fund|balance)|out of credit|no credits? (left|remaining)|credits? (exhausted|balance)|payment required|top.?up|add credits|negative balance/.test(m)) return "credits";
  if (s === 401 || /invalid (api )?(key|token)|api key (is )?(invalid|not valid)|api[_ ]key_invalid|unauthori[sz]ed|rejected the (api )?(key|token)|(key|token) (was )?rejected|expired (api )?(key|token)|(token|key) (is )?(invalid|expired)/.test(m)) return "key";
  if (s === 403 && !/quota|limit|rate/.test(m)) return "key";
  if (/limit:\s*0\b|not available on (the )?free|free tier|requires? (a )?paid|upgrade (your )?plan|not included in your plan/.test(m)) return "plan";
  if (s === 429 || /rate.?limit|too many requests|quota|exceeded/.test(m)) {
    if (/per.?day|daily|tokens per day|requests per day|\btpd\b|\brpd\b|free-models-per-day|current quota/.test(m)) return "quota";
    return "rate";
  }
  if (s === 0 || s >= 500 || /timed? ?out|timeout|network|unreachable|econn|enotfound|socket|fetch failed|didn't answer|aborted|unavailable/.test(m)) return "down";
  return "other";
}

function titleFor(id: ServiceId, kind: ErrorKind): string {
  const l = SERVICES[id].label;
  switch (kind) {
    case "credits":
      return `${l} is out of credits`;
    case "key":
      return `${l} rejected the API key`;
    case "plan":
      return id === "gemini_search" ? "Google Search isn't available on this Gemini key" : `${l} isn't available on this plan`;
    case "quota":
      return `${l} has used up its daily limit`;
    case "rate":
      return `${l} is rate-limiting requests`;
    case "down":
      return `${l} isn't answering`;
    default:
      return `${l} is returning errors`;
  }
}

const SHORT: Record<ErrorKind, string> = {
  credits: "Out of credits",
  key: "Key rejected",
  plan: "Not on this plan",
  quota: "Daily limit used up",
  rate: "Rate-limited",
  down: "Not answering",
  other: "Errors",
};

function adviceFor(id: ServiceId, kind: ErrorKind): string {
  const c = SERVICES[id].console;
  const where = c ? ` (${c.label})` : "";
  if (kind === "credits") {
    if (id === "no2bounce" || id === "anymail") return `Top up ${SERVICES[id].label}${where}. Leads waiting for it are retried by themselves as soon as a call works again.`;
    return `Add credits${where}. The agent uses it again as soon as a call works.`;
  }
  if (kind === "key") return "Check the key, then save a new one (or press Test) in Agent → Connections.";
  if (kind === "plan") {
    if (id === "gemini_search" || id === "gemini") return "Turn billing on for the key's Google Cloud project, then press Test on the Gemini key in Agent → Connections.";
    return `Upgrade the plan${where}, then press Test in Agent → Connections.`;
  }
  if (kind === "quota") return id === "gemini" ? "Google resets daily limits at midnight Pacific time; check usage and billing in Google AI Studio." : `It resets by itself; check the limits${where}.`;
  if (kind === "rate") return "Too many requests at once. The agent slows down and tries again by itself.";
  if (kind === "down") return "The agent keeps trying. If it lasts, check the service's status page.";
  return "The agent keeps trying. The error below is what the service answered.";
}

/* ------------------------------- recording ------------------------------- */

interface Rec {
  service: ServiceId;
  state: "ok" | "error" | "unknown";
  kind: ErrorKind | null;
  message: string | null;
  status: number | null;
  since: string | null;
  lastErrorAt: string | null;
  lastOkAt: string | null;
  fails: number;
  credits: Credits | null;
}

function recOf(r: Row | undefined, id: ServiceId): Rec {
  return {
    service: id,
    state: r?.state === "ok" || r?.state === "error" ? r.state : "unknown",
    kind: (r?.kind as ErrorKind) || null,
    message: r?.message || null,
    status: r?.status == null ? null : Number(r.status),
    since: r?.since || null,
    lastErrorAt: r?.last_error_at || null,
    lastOkAt: r?.last_ok_at || null,
    fails: Number(r?.fails) || 0,
    credits: parseJson<Credits | null>(r?.credits_json, null),
  };
}

async function readRec(id: ServiceId): Promise<Rec> {
  return recOf((await q(`SELECT * FROM service_health WHERE service = ?`, [id]))[0], id);
}

// Services whose stored balance is 0: the next call that works must refresh it.
const zeroBalance = new Set<ServiceId>();

async function writeRec(r: Rec) {
  if (r.credits?.left != null && r.credits.left <= 0) zeroBalance.add(r.service);
  else zeroBalance.delete(r.service);
  await q(
    `INSERT INTO service_health (service, state, kind, message, status, since, last_error_at, last_ok_at, fails, credits_json, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT (service) DO UPDATE SET state = ?, kind = ?, message = ?, status = ?, since = ?, last_error_at = ?, last_ok_at = ?, fails = ?, credits_json = ?, updated_at = ?`,
    (() => {
      const v = [r.state, r.kind, r.message, r.status, r.since, r.lastErrorAt, r.lastOkAt, r.fails, r.credits ? JSON.stringify(r.credits) : null, nowIso()];
      return [r.service, ...v, ...v];
    })()
  );
}

/** Blocks the work right away, or only once it has lasted. */
export function severityOf(r: Pick<Rec, "state" | "kind" | "fails" | "since">, now = Date.now()): ServiceStatus {
  if (r.state !== "error") return r.state === "ok" ? "ok" : "unknown";
  if (r.kind && BLOCKING_NOW.includes(r.kind)) return "down";
  const age = r.since ? now - Date.parse(r.since) : 0;
  return r.fails >= SUSTAINED_FAILS || age >= SUSTAINED_MS ? "down" : "degraded";
}

// One write at a time, in order: two calls finishing together can't undo each other.
let chain: Promise<unknown> = Promise.resolve();
function serial(fn: () => Promise<void>) {
  chain = chain.then(fn).catch((e) => console.error(`[health] ${String((e as any)?.message || e)}`));
}
/** Tests: wait for every recorded result to be written. */
export async function settleHealth() {
  await chain;
  await flushUsage();
}

const lastOkWrite = new Map<ServiceId, number>();
const memState = new Map<ServiceId, "ok" | "error" | "unknown">();
let mute = false;
/** Tests / scripts: stop recording (mocked AI calls never report). */
export function muteHealth(on: boolean) {
  mute = on;
}

/**
 * A call worked. `probe` = a free check (key valid / credits left): it can't
 * prove credits are back, so it only ends an outage when the numbers say so.
 */
export function noteOk(id: ServiceId, opts: { probe?: boolean; credits?: Credits | null } = {}) {
  if (mute) return;
  bump(id, "calls");
  // A working service, recorded recently: nothing to write.
  if (!opts.probe && !opts.credits && memState.get(id) === "ok" && !zeroBalance.has(id) && Date.now() - (lastOkWrite.get(id) || 0) < OK_WRITE_EVERY_MS) return;
  serial(async () => {
    await ensureHealthTables();
    const cur = await readRec(id);
    let credits = opts.credits !== undefined ? opts.credits : cur.credits;
    // A real call just worked, so a stored "0 left" is out of date (the account
    // was topped up). Forget it and fetch the new balance with the free check.
    const staleZero = !opts.probe && opts.credits === undefined && credits?.left != null && credits.left <= 0;
    if (staleZero) {
      credits = null;
      setTimeout(() => probe(id).catch(() => {}), 0);
    }
    if (cur.state === "error") {
      const clears = !opts.probe || probeClears(cur.kind, opts.credits);
      if (!clears) {
        if (opts.credits !== undefined) await writeRec({ ...cur, credits });
        return;
      }
      const lasted = cur.since ? durationText(Date.now() - Date.parse(cur.since)) : "";
      await writeRec({ ...cur, state: "ok", kind: null, message: null, status: null, since: null, fails: 0, lastOkAt: nowIso(), credits });
      memState.set(id, "ok");
      lastOkWrite.set(id, Date.now());
      await logEvent("system", `${SERVICES[id].label} works again${lasted ? ` (the problem lasted ${lasted})` : ""}.`, { level: "success" });
      await onRecovered(id);
      checkAlertsSoon();
      return;
    }
    await writeRec({ ...cur, state: "ok", fails: 0, lastOkAt: nowIso(), credits });
    memState.set(id, "ok");
    lastOkWrite.set(id, Date.now());
  });
}

function probeClears(kind: ErrorKind | null, credits: Credits | null | undefined): boolean {
  if (kind === "credits") return !!credits && credits.left != null && credits.left > 0;
  // A daily quota or a plan limit only ends when a real call works.
  if (kind === "quota" || kind === "plan") return false;
  return true;
}

/** A call failed. Kept (and shown) until a call to the same service works. */
export function noteError(id: ServiceId, err: { status?: number; message: string; kind?: ErrorKind }) {
  if (mute) return;
  bump(id, "errors");
  const kind = err.kind || classifyError(err.status, err.message);
  const message = oneLine(err.message, 400);
  serial(async () => {
    await ensureHealthTables();
    const cur = await readRec(id);
    const fresh = cur.state !== "error";
    const now = nowIso();
    const next: Rec = {
      ...cur,
      state: "error",
      kind,
      message,
      status: err.status == null ? null : Number(err.status),
      since: fresh ? now : cur.since || now,
      lastErrorAt: now,
      fails: fresh ? 1 : cur.fails + 1,
    };
    // Out of credits: the balance is 0, whatever the last check said.
    if (kind === "credits" && cur.credits) next.credits = { ...cur.credits, left: 0, low: true, label: "No credits left", checkedAt: now };
    await writeRec(next);
    memState.set(id, "error");
    if (fresh || cur.kind !== kind) {
      const blocking = BLOCKING_NOW.includes(kind);
      await logEvent("system", `${titleFor(id, kind)}: ${message}`, { level: blocking ? "error" : "warn" });
    }
    if (BLOCKING_NOW.includes(kind) || severityOf(next) === "down") checkAlertsSoon();
  });
}

/** Store fresh credit numbers without changing the state. */
export function noteCredits(id: ServiceId, credits: Credits | null) {
  if (mute) return;
  serial(async () => {
    await ensureHealthTables();
    const cur = await readRec(id);
    await writeRec({ ...cur, credits });
  });
}

/* --------------------------------- usage --------------------------------- */

const pending = new Map<string, { calls: number; errors: number; units: number }>();
function bump(id: ServiceId, field: "calls" | "errors" | "units", n = 1) {
  const k = `${id}|${todayUtc()}`;
  const p = pending.get(k) || { calls: 0, errors: 0, units: 0 };
  p[field] += n;
  pending.set(k, p);
}
/** Credits spent on a service (No2Bounce: one per address submitted). */
export function noteUnits(id: ServiceId, n = 1) {
  if (mute) return;
  bump(id, "units", n);
  if (n > 0) lastUnitAt.set(id, nowIso());
}
const lastUnitAt = new Map<ServiceId, string>();
async function flushUsage() {
  if (!pending.size) return;
  const items = [...pending.entries()];
  pending.clear();
  try {
    await ensureHealthTables();
    for (const [k, v] of items) {
      const [service, day] = k.split("|");
      await q(
        `INSERT INTO service_usage (service, day, calls, errors, units) VALUES (?,?,?,?,?)
         ON CONFLICT (service, day) DO UPDATE SET calls = service_usage.calls + ?, errors = service_usage.errors + ?, units = service_usage.units + ?`,
        [service, day, v.calls, v.errors, v.units, v.calls, v.errors, v.units]
      );
    }
  } catch (e) {
    console.error(`[health] usage: ${String((e as any)?.message || e)}`);
  }
}

/* --------------------------- what it holds up --------------------------- */

// Leads the pipeline parked because of a service. They are released (retried on
// the next pass) the moment the service works again, instead of waiting out
// their 12-24 hour hold.
const HOLDS: Partial<Record<ServiceId, string[]>> = {
  no2bounce: ["%couldn't be checked right now%"],
  anymail: ["%Anymail Finder wasn't asked%"],
};

function holdWhere(id: ServiceId): { sql: string; params: string[] } | null {
  const pats = HOLDS[id];
  if (!pats?.length) return null;
  return { sql: `(${pats.map(() => "stage_reason LIKE ?").join(" OR ")})`, params: pats };
}

async function heldCount(id: ServiceId): Promise<number> {
  const w = holdWhere(id);
  if (!w) return 0;
  try {
    return Number((await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE stage IN ('found','researched','contact_found') AND ${w.sql}`, w.params))[0]?.n) || 0;
  } catch {
    return 0;
  }
}

/** Retry the leads held for this service on the next pass. Returns how many. */
export async function releaseHolds(id: ServiceId, limit?: number): Promise<number> {
  const w = holdWhere(id);
  if (!w) return 0;
  try {
    const rows = await q(
      `SELECT id FROM prospects WHERE stage IN ('found','researched','contact_found') AND next_action_at IS NOT NULL AND ${w.sql} ORDER BY next_action_at ASC${limit ? ` LIMIT ${Math.max(1, Math.floor(limit))}` : ""}`,
      w.params
    );
    for (const r of rows) await q(`UPDATE prospects SET next_action_at = NULL WHERE id = ?`, [r.id]);
    return rows.length;
  } catch {
    return 0;
  }
}

async function onRecovered(id: ServiceId) {
  const n = await releaseHolds(id);
  if (n) await logEvent("system", `${plural(n, "lead")} that waited for ${SERVICES[id].label} ${n === 1 ? "is" : "are"} tried again on the next pass.`, { level: "info" });
}

async function approvedWaiting(): Promise<number> {
  try {
    return Number((await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects p JOIN campaigns c ON c.id = p.campaign_id WHERE p.stage = 'approved' AND COALESCE(c.engine,'instantly') <> 'own'`))[0]?.n) || 0;
  } catch {
    return 0;
  }
}

async function stageCount(stages: string[]): Promise<number> {
  try {
    return Number((await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE stage IN (${stages.map(() => "?").join(",")})`, stages))[0]?.n) || 0;
  } catch {
    return 0;
  }
}

/* ---------------------------------- view --------------------------------- */

export interface ServiceView {
  id: ServiceId | "mail_accounts" | "anymail_cap";
  label: string;
  role: string;
  configured: boolean;
  status: ServiceStatus;
  /** Status in context: a provider down while another AI does the work is "warn", not "bad". */
  tone: Tone;
  kind: ErrorKind | null;
  /** "Working", "Out of credits" … */
  headline: string;
  /** What the service answered, word for word (shortened). */
  message: string | null;
  advice: string | null;
  fallback: string | null;
  since: string | null;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  fails: number;
  credits: Credits | null;
  usage: { calls: number; errors: number; units: number; monthUnits: number };
  /** Paid-per-use services (No2Bounce, Anymail Finder): credits spent and the pace. */
  spend: Spend | null;
  impact: { count: number; text: string } | null;
  console: { url: string; label: string } | null;
}

export interface Problem {
  id: string;
  service: string;
  /** The service's name ("No2Bounce", "AI"), for "… works again". */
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
  problems: Problem[];
  /** Worst tone across the problems (for the app-wide bar). */
  worst: "bad" | "warn" | null;
}

async function configuredMap(): Promise<Record<ServiceId, boolean>> {
  const out = Object.fromEntries(SERVICE_IDS.map((s) => [s, false])) as Record<ServiceId, boolean>;
  try {
    const { getLlmConfig } = await import("../llm");
    const cfg = await getLlmConfig();
    out.gemini = !!cfg.keys.gemini;
    out.gemini_search = !!cfg.keys.gemini;
    out.groq = !!cfg.keys.groq;
    out.openrouter = !!cfg.keys.openrouter;
  } catch {
    /* no AI module */
  }
  try {
    out.instantly = await (await import("../instantly")).instantlyConfigured();
  } catch {
    /* absent */
  }
  try {
    out.no2bounce = await (await import("../verify")).verifierConfigured();
  } catch {
    /* absent */
  }
  try {
    out.anymail = await (await import("../finder")).finderConfigured();
  } catch {
    /* absent */
  }
  out.web = true;
  return out;
}

async function usageMap(): Promise<Map<string, { calls: number; errors: number; units: number; monthUnits: number }>> {
  await flushUsage();
  const out = new Map<string, { calls: number; errors: number; units: number; monthUnits: number }>();
  const today = todayUtc();
  const month = today.slice(0, 7);
  try {
    for (const r of await q(`SELECT service, day, calls, errors, units FROM service_usage WHERE day >= ?`, [`${month}-01`])) {
      const u = out.get(String(r.service)) || { calls: 0, errors: 0, units: 0, monthUnits: 0 };
      if (r.day === today) {
        u.calls += Number(r.calls) || 0;
        u.errors += Number(r.errors) || 0;
        u.units += Number(r.units) || 0;
      }
      u.monthUnits += Number(r.units) || 0;
      out.set(String(r.service), u);
    }
  } catch {
    /* fresh database */
  }
  return out;
}

/* ------------------------------ credit spend ------------------------------ */
// For the services that charge per use: what was spent, when, and how long the
// balance lasts at this pace. Counted exactly (service_usage) from the day the
// health records started; before that (and as a floor on that day) from the
// work itself: No2Bounce answers in email_verifications, charged Anymail
// lookups in finder_cache.

export interface Spend {
  /** What one credit buys, singular / plural. */
  what: [string, string];
  today: number;
  week: number;
  month: number;
  /** Last 14 days, oldest first (UTC days). */
  days: { day: string; units: number }[];
  /** When a credit was last spent. */
  lastAt: string | null;
  /** A credit spent in the last 15 minutes. */
  active: boolean;
  /** Average per day over the last 7 days. */
  perDay: number;
  /** Credits left ÷ the 7-day pace (null when either is unknown). */
  daysLeft: number | null;
}

const PAID: Partial<Record<ServiceId, [string, string]>> = {
  no2bounce: ["address check", "address checks"],
  anymail: ["credit", "credits"],
};
const SPEND_DAYS = 14;
const ACTIVE_MS = 15 * 60_000;

const dayIso = (msAgoDays: number) => new Date(Date.now() - msAgoDays * 86400_000).toISOString().slice(0, 10);

async function derivedSpend(id: ServiceId, fromDay: string): Promise<{ byDay: Map<string, number>; lastAt: string | null }> {
  const byDay = new Map<string, number>();
  let lastAt: string | null = null;
  try {
    if (id === "no2bounce") {
      for (const r of await q(
        `SELECT substr(checked_at, 1, 10) AS day, CAST(count(*) AS INTEGER) AS n, max(checked_at) AS last FROM email_verifications WHERE source = 'no2bounce' AND checked_at >= ? GROUP BY substr(checked_at, 1, 10)`,
        [`${fromDay}T00:00:00.000Z`]
      )) {
        byDay.set(String(r.day), Number(r.n) || 0);
        if (r.last && (!lastAt || String(r.last) > lastAt)) lastAt = String(r.last);
      }
    } else if (id === "anymail") {
      for (const r of await q(`SELECT result_json, checked_at FROM finder_cache WHERE checked_at >= ? AND result_json LIKE ?`, [`${fromDay}T00:00:00.000Z`, '%"found"%'])) {
        const res = parseJson<any>(r.result_json, null);
        const n = Number(res?.credits) || 0;
        if (res?.status !== "found" || n <= 0) continue;
        const day = String(r.checked_at).slice(0, 10);
        byDay.set(day, (byDay.get(day) || 0) + n);
        if (!lastAt || String(r.checked_at) > lastAt) lastAt = String(r.checked_at);
      }
    }
  } catch {
    /* tables not created yet */
  }
  return { byDay, lastAt };
}

async function spendFor(id: ServiceId, credits: Credits | null): Promise<Spend | null> {
  const what = PAID[id];
  if (!what) return null;
  const fromDay = dayIso(SPEND_DAYS - 1);
  const monthStart = `${todayUtc().slice(0, 7)}-01`;
  const since = fromDay < monthStart ? fromDay : monthStart;
  const recorded = new Map<string, number>();
  try {
    for (const r of await q(`SELECT day, units FROM service_usage WHERE service = ? AND day >= ?`, [id, since])) recorded.set(String(r.day), Number(r.units) || 0);
  } catch {
    /* fresh database */
  }
  const derived = await derivedSpend(id, since);
  // Either source alone can undercount a day (before the records began / answers
  // re-checked later), never overcount: take the larger.
  const unitsOn = (day: string) => Math.max(recorded.get(day) || 0, derived.byDay.get(day) || 0);
  const allDays = new Set([...recorded.keys(), ...derived.byDay.keys()]);
  const days = Array.from({ length: SPEND_DAYS }, (_, i) => {
    const day = dayIso(SPEND_DAYS - 1 - i);
    return { day, units: unitsOn(day) };
  });
  const today = days[days.length - 1].units;
  const week = days.slice(-7).reduce((s, d) => s + d.units, 0);
  let month = 0;
  for (const day of allDays) if (day >= monthStart) month += unitsOn(day);
  if (id === "anymail") {
    // Its own exact monthly ledger (the monthly cap reads it too).
    try {
      const r = await q(`SELECT CAST(COALESCE(sum(credits), 0) AS INTEGER) AS n FROM finder_usage WHERE month = ?`, [todayUtc().slice(0, 7)]);
      month = Math.max(month, Number(r[0]?.n) || 0);
    } catch {
      /* finder never used */
    }
  }
  const mem = lastUnitAt.get(id) || null;
  const lastAt = [mem, derived.lastAt].filter(Boolean).sort().pop() || null;
  const perDay = Math.round((week / 7) * 10) / 10;
  const left = credits?.left;
  return {
    what,
    today,
    week,
    month,
    days,
    lastAt,
    active: !!lastAt && Date.now() - Date.parse(lastAt) < ACTIVE_MS,
    perDay,
    daysLeft: left != null && left > 0 && perDay > 0 ? Math.floor(left / perDay) : left === 0 ? 0 : null,
  };
}

function durationText(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 2) return "a minute";
  if (min < 90) return `${min} minutes`;
  const h = Math.round(min / 60);
  if (h < 36) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

const sinceText = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `since ${date}, ${d.toISOString().slice(11, 16)} UTC`;
};

let viewCache: { at: number; data: HealthView } | null = null;
export const clearHealthCache = () => {
  viewCache = null;
};

export async function healthView(opts: { fresh?: boolean } = {}): Promise<HealthView> {
  if (!opts.fresh && viewCache && Date.now() - viewCache.at < 15_000) return viewCache.data;
  await ensureHealthTables();
  await chain;
  const recs = new Map<ServiceId, Rec>();
  for (const r of await q(`SELECT * FROM service_health`)) {
    if (SERVICE_IDS.includes(r.service)) recs.set(r.service, recOf(r, r.service));
  }
  const conf = await configuredMap();
  const usage = await usageMap();
  const now = Date.now();

  // The AI module's own pause / search-block state backs up the recorded calls
  // (a paused Gemini model isn't called at all, so nothing new is recorded).
  let aiState: any = null;
  try {
    aiState = await (await import("../llm")).aiStatus();
  } catch {
    aiState = null;
  }

  const base = (id: ServiceId): ServiceView => {
    const r = recs.get(id) || recOf(undefined, id);
    const configured = conf[id];
    let status: ServiceStatus = configured ? severityOf(r, now) : "off";
    let kind = r.state === "error" ? r.kind : null;
    let message = r.state === "error" ? r.message : null;
    let since = r.state === "error" ? r.since : null;
    if (configured && id === "gemini" && aiState) {
      const main = (aiState.providers?.gemini?.paused || []).find((p: any) => p.model === aiState.providers.gemini.model);
      if (main && status !== "down") {
        status = main.kind === "minute" ? "degraded" : "down";
        kind = main.kind === "key" ? "key" : main.kind === "plan" ? "plan" : main.kind === "minute" ? "rate" : "quota";
        message = main.error;
        since = main.at;
      }
    }
    if (configured && id === "gemini_search" && aiState?.search?.blocked && status !== "down") {
      const b = aiState.search.blocked;
      status = b.kind === "key" ? "down" : "degraded";
      kind = b.kind === "key" ? "plan" : "rate";
      message = b.error;
      since = b.at;
    }
    const u = usage.get(id) || { calls: 0, errors: 0, units: 0, monthUnits: 0 };
    return {
      id,
      label: SERVICES[id].label,
      role: SERVICES[id].role,
      configured,
      status,
      tone: status === "down" ? "bad" : status === "degraded" ? "warn" : status === "ok" ? "good" : "muted",
      kind,
      headline: status === "off" ? "Not connected" : status === "ok" ? "Working" : status === "unknown" ? "Not used yet" : kind ? SHORT[kind] : "Errors",
      message,
      advice: kind && (status === "down" || status === "degraded") ? adviceFor(id, kind) : null,
      fallback: null,
      since,
      lastOkAt: r.lastOkAt,
      lastErrorAt: r.lastErrorAt,
      fails: r.fails,
      credits: r.credits,
      usage: u,
      spend: null,
      impact: null,
      console: SERVICES[id].console,
    };
  };

  const svc = Object.fromEntries(SERVICE_IDS.map((id) => [id, base(id)])) as Record<ServiceId, ServiceView>;
  for (const id of Object.keys(PAID) as ServiceId[]) {
    if (!svc[id].configured) continue;
    const sp = await spendFor(id, svc[id].credits);
    svc[id].spend = sp;
    // At this pace it runs out within 3 days: low, whatever the raw number.
    const c = svc[id].credits;
    if (sp && c && c.left != null && c.left > 0 && sp.daysLeft != null && sp.daysLeft <= 3) svc[id].credits = { ...c, low: true };
  }
  const broken = (v: ServiceView) => v.configured && v.status === "down";
  const usable = (v: ServiceView) => v.configured && v.status !== "down";

  // AI: one provider down is fine while another one answers.
  const aiConfigured = AI.filter((id) => svc[id].configured);
  const aiUsable = aiConfigured.filter((id) => usable(svc[id]));
  for (const id of aiConfigured) {
    const v = svc[id];
    if (v.status !== "down" && v.status !== "degraded") continue;
    if (aiUsable.some((o) => o !== id)) {
      v.tone = "warn";
      v.fallback = `${aiUsable.filter((o) => o !== id).map((o) => SERVICES[o].label).join(" and ")} ${aiUsable.length > 2 ? "do" : "does"} the work meanwhile.`;
    } else if (v.status === "down") {
      v.tone = "bad";
    }
  }
  const aiAllDown = aiConfigured.length > 0 && aiUsable.length === 0;

  // Finding companies: Gemini search first, the free web search behind it.
  const searchUsable = usable(svc.gemini_search) && !broken(svc.gemini);
  if (svc.gemini_search.configured && (svc.gemini_search.status === "down" || svc.gemini_search.status === "degraded")) {
    svc.gemini_search.tone = broken(svc.web) ? "bad" : "warn";
    svc.gemini_search.fallback = broken(svc.web) ? null : "New companies come from the free web search meanwhile (slower, fewer results).";
  }
  if (svc.web.status === "down" || svc.web.status === "degraded") {
    svc.web.tone = searchUsable ? "warn" : "bad";
    svc.web.fallback = searchUsable ? "Google Search through Gemini does the finding, so this only matters if that stops." : null;
  }
  if (svc.web.status === "unknown") svc.web.headline = "Not needed yet";

  // What each problem holds up, in numbers.
  const noAnswer = svc.no2bounce.configured ? await heldCount("no2bounce") : 0;
  if (noAnswer && svc.no2bounce.status !== "ok") svc.no2bounce.impact = { count: noAnswer, text: `${plural(noAnswer, "lead")} ${noAnswer === 1 ? "is" : "are"} waiting for an address check, so ${noAnswer === 1 ? "it" : "they"} can't be written or sent.` };
  const noFinder = svc.anymail.configured ? await heldCount("anymail") : 0;
  if (noFinder && svc.anymail.status !== "ok") svc.anymail.impact = { count: noFinder, text: `${plural(noFinder, "lead")} ${noFinder === 1 ? "is" : "are"} waiting for Anymail Finder to find a decision maker or address.` };
  if (svc.instantly.configured && svc.instantly.status !== "ok") {
    const n = await approvedWaiting();
    svc.instantly.impact = { count: n, text: `${n ? `${plural(n, "approved email")} can't be handed to Instantly, and ` : ""}replies aren't being pulled into the Inbox.` };
  }

  const list: ServiceView[] = SERVICE_IDS.filter((id) => id !== "gemini_search" || svc.gemini.configured).map((id) => svc[id]);

  // Anymail Finder's monthly cap is OUR limit, but it stops leads just the same.
  let capView: ServiceView | null = null;
  if (svc.anymail.configured) {
    try {
      const { usageThisMonth, PERSON_COST } = await import("../finder");
      const fu = await usageThisMonth();
      if (fu.left < PERSON_COST) {
        capView = {
          ...svc.anymail,
          id: "anymail_cap",
          label: "Anymail Finder monthly cap",
          role: "The most credits the agent may spend on Anymail Finder this month.",
          status: "down",
          tone: "bad",
          kind: null,
          headline: "Cap reached",
          message: `${fu.credits} of ${fu.cap} credits used in ${fu.month}.`,
          spend: null,
          advice: "Raise the monthly cap in Agent → Connections (Anymail Finder card), or wait for next month.",
          impact: noFinder ? svc.anymail.impact || { count: noFinder, text: `${plural(noFinder, "lead")} wait for Anymail Finder.` } : null,
          console: null,
        };
      }
      // Low on credits on the account (from the free /account check).
      const cr = svc.anymail.credits;
      if (cr && cr.left != null && svc.anymail.status === "ok") cr.low = cr.low || cr.left < Math.max(25, Math.min(100, Math.round(fu.cap * 0.1)));
    } catch {
      /* finder absent */
    }
  }

  // Your own mailboxes (Google / Microsoft sign-ins), from the mailbox records.
  let mailView: ServiceView | null = null;
  try {
    const own = await q(`SELECT email, auth_status, auth_error, updated_at FROM mailboxes WHERE provider IN ('google','microsoft') AND missing_since IS NULL`);
    if (own.length) {
      const failed = own.filter((m) => m.auth_status === "failed");
      mailView = {
        id: "mail_accounts",
        label: "Your own mailboxes",
        role: "Google Workspace / Microsoft 365 sign-ins that send and read campaign mail.",
        configured: true,
        status: failed.length ? "down" : "ok",
        tone: failed.length ? "bad" : "good",
        kind: failed.length ? "key" : null,
        headline: failed.length ? `${failed.length} of ${own.length} signed out` : `${own.length} signed in`,
        message: failed.length ? `${failed.map((m) => m.email).join(", ")}: ${oneLine(failed[0].auth_error || "sign-in stopped working", 200)}` : null,
        advice: failed.length ? "Sign in again on the Mailboxes tab." : null,
        fallback: null,
        since: failed.length ? String(failed[0].updated_at || "") || null : null,
        lastOkAt: null,
        lastErrorAt: null,
        fails: failed.length,
        credits: null,
        usage: { calls: 0, errors: 0, units: 0, monthUnits: 0 },
        spend: null,
        impact: failed.length ? { count: failed.length, text: `${plural(failed.length, "mailbox", "mailboxes")} can't send or read replies until signed in again.` } : null,
        console: null,
      };
    }
  } catch {
    /* engine not migrated */
  }
  if (mailView) list.splice(1, 0, mailView);
  if (capView) list.splice(list.indexOf(svc.anymail) + 1, 0, capView);

  /* ------------------------------ problems ------------------------------ */
  const problems: Problem[] = [];
  const push = (p: Problem) => problems.push(p);
  const body = (v: ServiceView) =>
    [v.impact?.text, v.fallback, v.message ? `${v.label} said: "${oneLine(v.message, 180)}"` : null, v.advice].filter(Boolean).join(" ");

  if (aiAllDown) {
    const first = svc[aiConfigured.find((id) => svc[id].status === "down") || aiConfigured[0]];
    const waiting = await stageCount(["verified", "found"]);
    push({
      id: "ai-all",
      service: "ai",
      label: "AI",
      tone: "bad",
      title: "No AI provider is answering",
      body: `${aiConfigured.map((id) => `${SERVICES[id].label}: ${(svc[id].kind && SHORT[svc[id].kind!]) || "errors"}`).join(" · ")}. Research, scoring and writing have stopped${waiting ? ` (${plural(waiting, "lead")} waiting)` : ""}. ${first.advice || ""}`.trim(),
      since: first.since,
      count: waiting || undefined,
    });
  }
  for (const v of list) {
    if (!v.configured || v.status === "ok" || v.status === "off" || v.status === "unknown") continue;
    if (AI.includes(v.id as ServiceId) && aiAllDown) continue; // said once above
    // A passing hiccup shows in the list, not as an alarm.
    if (v.status === "degraded") continue;
    const tone = v.tone === "bad" ? "bad" : "warn";
    push({
      id: `svc-${v.id}`,
      service: v.id,
      label: v.id === "anymail_cap" ? "Anymail Finder" : v.label,
      tone,
      title: v.id === "anymail_cap" ? "Anymail Finder's monthly cap is reached" : v.id === "mail_accounts" ? v.headline.replace(/^(\d+) of (\d+) signed out$/, (_m, a, b) => `${a} of your ${b} mailbox${b === "1" ? "" : "es"} ${a === "1" ? "is" : "are"} signed out`) : titleFor(v.id as ServiceId, v.kind || "other"),
      body: `${v.since ? `${sinceText(v.since).replace(/^s/, "S")}. ` : ""}${body(v)}`,
      since: v.since,
      count: v.impact?.count || undefined,
    });
  }
  // Running low (still working).
  for (const v of list) {
    const c = v.credits;
    if (!v.configured || v.status === "down" || !c || !c.low || c.left == null) continue;
    push({
      id: `low-${v.id}`,
      service: v.id,
      label: v.label,
      tone: "warn",
      title: `${v.label} is running low`,
      body: `${c.label}${v.spend && v.spend.perDay > 0 ? `, and the agent spends about ${v.spend.perDay.toLocaleString()} a day${v.spend.daysLeft != null ? ` (enough for ${v.spend.daysLeft < 1 ? "less than a day" : plural(v.spend.daysLeft, "more day")})` : ""}` : ""}. Top up before it runs out: leads that need it stop moving when it does.`,
      since: null,
      count: c.left,
    });
  }
  problems.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1));

  const data: HealthView = {
    generatedAt: new Date(now).toISOString(),
    services: list,
    problems,
    worst: problems.some((p) => p.tone === "bad") ? "bad" : problems.length ? "warn" : null,
  };
  viewCache = { at: Date.now(), data };
  return data;
}

/* --------------------------------- probes -------------------------------- */
// Free checks only: a key that was revoked or an account that ran dry shows up
// even while nothing happens to need it.

async function timed(url: string, init: RequestInit = {}, ms = 20_000): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  const text = await res.text().catch(() => "");
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* text */
  }
  return { status: res.status, body };
}

const errText = (b: any, status: number) => oneLine((b && (b.error?.message || b.message || b.error)) || `HTTP ${status}`, 240);

/** Numbers No2Bounce's token check returns (limit / used / remaining), whatever they are called. */
export function n2bCredits(body: any): Credits | null {
  const found: Record<string, number> = {};
  const walk = (o: any, depth: number) => {
    if (!o || typeof o !== "object" || depth > 3) return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "number" && Number.isFinite(v)) found[k.toLowerCase()] = v;
      else if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) found[k.toLowerCase()] = Number(v);
      else if (v && typeof v === "object") walk(v, depth + 1);
    }
  };
  walk(body, 0);
  const pick = (re: RegExp) => Object.entries(found).find(([k]) => re.test(k))?.[1];
  let left = pick(/remain|balance|credits?_?left|available|left/);
  const limit = pick(/limit|alloc|total|quota/);
  const used = pick(/used|consum|usage/);
  if (left == null && limit != null && used != null) left = Math.max(0, limit - used);
  if (left == null) return null;
  return {
    left,
    unit: "credits",
    label: `${left.toLocaleString()} credits left${limit != null ? ` of ${limit.toLocaleString()} on this API token` : ""}`,
    low: left < 100,
    checkedAt: nowIso(),
  };
}

async function probe(id: ServiceId): Promise<void> {
  try {
    // The key tests record their own result (for the saved key only).
    if (id === "anymail") {
      const { testAnymail, finderConfigured } = await import("../finder");
      if (await finderConfigured()) await testAnymail();
      return;
    }
    if (id === "no2bounce") {
      const { testNo2Bounce, verifierConfigured } = await import("../verify");
      if (await verifierConfigured()) await testNo2Bounce();
      return;
    }
    if (id === "instantly") {
      // A real (free) call: instantlyCall records the result itself.
      const { testConnection, instantlyConfigured } = await import("../instantly");
      if (await instantlyConfigured()) await testConnection();
      return;
    }
    const { getLlmConfig } = await import("../llm");
    const cfg = await getLlmConfig();
    if (id === "gemini" && cfg.keys.gemini) {
      const r = await timed(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(cfg.keys.gemini)}`);
      if (r.status === 200) noteOk("gemini", { probe: true });
      else if (r.status === 400 || r.status === 401 || r.status === 403) noteError("gemini", { status: r.status, message: errText(r.body, r.status), kind: "key" });
      else if (r.status >= 500) noteError("gemini", { status: r.status, message: errText(r.body, r.status) });
      return;
    }
    if (id === "groq" && cfg.keys.groq) {
      const r = await timed("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${cfg.keys.groq}` } });
      if (r.status === 200) noteOk("groq", { probe: true });
      else if (r.status === 401 || r.status === 403) noteError("groq", { status: r.status, message: errText(r.body, r.status), kind: "key" });
      else if (r.status >= 500) noteError("groq", { status: r.status, message: errText(r.body, r.status) });
      return;
    }
    if (id === "openrouter" && cfg.keys.openrouter) {
      const r = await timed("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${cfg.keys.openrouter}` } });
      if (r.status === 200) {
        const d = r.body?.data || {};
        const left = d.limit_remaining == null ? null : Number(d.limit_remaining);
        const credits: Credits | null =
          left != null && Number.isFinite(left)
            ? { left: Math.round(left * 100) / 100, unit: "USD", label: `$${left.toFixed(2)} left on the OpenRouter key`, low: left < 1, checkedAt: nowIso() }
            : d.is_free_tier
              ? { left: null, unit: "requests", label: "Free tier: a daily request limit, no credits", low: false, checkedAt: nowIso() }
              : null;
        noteOk("openrouter", { probe: true, credits });
      } else if (r.status === 401 || r.status === 403) noteError("openrouter", { status: r.status, message: errText(r.body, r.status), kind: "key" });
      else if (r.status === 402) noteError("openrouter", { status: r.status, message: errText(r.body, r.status), kind: "credits" });
      else if (r.status >= 500) noteError("openrouter", { status: r.status, message: errText(r.body, r.status) });
      return;
    }
  } catch (e: any) {
    // The check itself couldn't reach the service: a network blip, not a verdict.
    console.error(`[health] probe ${id}: ${String(e?.message || e)}`);
  }
}

let probing: Promise<void> | null = null;
/** Run every free check now (key valid, credits left). */
export function probeAll(): Promise<void> {
  if (!probing) {
    probing = (async () => {
      for (const id of ["instantly", "no2bounce", "anymail", "gemini", "groq", "openrouter"] as ServiceId[]) await probe(id);
      await settleHealth();
      clearHealthCache();
    })().finally(() => {
      probing = null;
    });
  }
  return probing;
}

/**
 * A key was saved, replaced or removed: the old key's record says nothing about
 * the new one. Start clean, check the new key, and give the waiting leads a go.
 */
export async function resetService(ids: ServiceId[]): Promise<void> {
  await ensureHealthTables();
  await chain;
  for (const id of ids) {
    await q(`DELETE FROM service_health WHERE service = ?`, [id]);
    memState.delete(id);
    zeroBalance.delete(id);
    lastOkWrite.delete(id);
  }
  clearHealthCache();
  for (const id of ids) {
    probe(id)
      .then(() => releaseHolds(id))
      .catch(() => {});
  }
}

/** "Check again" on one service: the free check, then the held leads go back in line. */
export async function retryService(id: ServiceId): Promise<{ released: number }> {
  await probe(id);
  await settleHealth();
  clearHealthCache();
  // The real test is the next real call: let the waiting leads make it.
  const released = await releaseHolds(id);
  return { released };
}

/* -------------------------------- alerting -------------------------------- */

// While a paid service is out, one held lead goes back in line every 15 minutes:
// its real call either fails (nothing lost, still out) or works (back on, every
// other held lead is released). Without it a top-up would only be noticed when
// the 12-24 hour holds run out.
const lastCanary = new Map<ServiceId, number>();
async function canaries() {
  await ensureHealthTables();
  for (const id of ["no2bounce", "anymail"] as ServiceId[]) {
    const r = await readRec(id);
    if (r.state !== "error") continue;
    if (Date.now() - (lastCanary.get(id) || 0) < 15 * 60_000) continue;
    lastCanary.set(id, Date.now());
    await releaseHolds(id, 1);
  }
}

let alertTimer: ReturnType<typeof setTimeout> | null = null;
function checkAlertsSoon() {
  if (alertTimer) return;
  alertTimer = setTimeout(() => {
    alertTimer = null;
    checkAlerts().catch((e) => console.error(`[health] alerts: ${String(e?.message || e)}`));
  }, 1500);
  (alertTimer as any).unref?.();
}

/**
 * New blocking problems -> one alert to the phone / computer each; a problem
 * that alerted and is now gone -> "works again". Remembered in settings, so a
 * restart never repeats an alert.
 */
export async function checkAlerts(): Promise<{ sent: string[]; cleared: string[] }> {
  clearHealthCache();
  const view = await healthView({ fresh: true });
  const bad = view.problems.filter((p) => p.tone === "bad");
  const alerted = parseJson<Record<string, { since: string | null; title: string; label: string; at: string }>>(await getSetting(ALERTED_KEY), {}) || {};
  const sent: string[] = [];
  const cleared: string[] = [];
  let push: typeof import("../push/service") | null = null;
  try {
    push = await import("../push/service");
  } catch {
    push = null;
  }
  for (const p of bad) {
    if (alerted[p.id]) continue;
    alerted[p.id] = { since: p.since, title: p.title, label: p.label, at: nowIso() };
    sent.push(p.id);
    await push?.alertService({ key: `${p.id}|${p.since || ""}`, title: p.title, body: p.body, recovered: false }).catch(() => {});
  }
  for (const [id, a] of Object.entries(alerted)) {
    if (bad.some((p) => p.id === id)) continue;
    delete alerted[id];
    cleared.push(id);
    const what = id === "svc-anymail_cap" ? "Anymail Finder has credits to spend again this month" : `${a.label || "The service"} works again`;
    await push?.alertService({ key: `${id}|${a.since || ""}`, title: what, body: "The agent is using it again, and leads that waited for it are back in line.", recovered: true }).catch(() => {});
  }
  if (sent.length || cleared.length) await setSetting(ALERTED_KEY, JSON.stringify(alerted));
  return { sent, cleared };
}

/* --------------------------------- worker --------------------------------- */

let started = false;
export function startHealthWorker() {
  if (started) return;
  started = true;
  const flush = setInterval(() => flushUsage().catch(() => {}), 30_000);
  (flush as any).unref?.();
  const minute = setInterval(() => {
    canaries()
      .then(() => checkAlerts())
      .catch((e) => console.error(`[health] check: ${String(e?.message || e)}`));
  }, 60_000);
  (minute as any).unref?.();
  const probes = setInterval(() => probeAll().catch(() => {}), 30 * 60_000);
  (probes as any).unref?.();
  setTimeout(() => probeAll().catch(() => {}), 30_000);
}
