// Service health in the UI:
//   ServicesCard       the Dashboard card: every outside service, its status,
//                      credits left and the last error word for word
//   ServiceProblemBar  a red bar on every other tab while a service stops leads or sending
//   ServiceStatusLine  one line under a key in Agent → Connections
import { useEffect, useRef, useState } from "react";
import { Button, cn, toast } from "../../lib/ui";
import { ago } from "../../lib/v2/core";
import {
  SERVICE_FOCUS_EVENT,
  focusService,
  healthApi,
  refreshHealth,
  setHealth,
  useHealth,
  type ServiceView,
} from "../../lib/v2/health";
import { goTab } from "../campaigns/parts";

const UNITS: Partial<Record<ServiceView["id"], [string, string]>> = {
  instantly: ["call", "calls"],
  gemini: ["call", "calls"],
  gemini_search: ["search", "searches"],
  groq: ["call", "calls"],
  openrouter: ["call", "calls"],
  web: ["search", "searches"],
  no2bounce: ["check", "checks"],
  anymail: ["lookup", "lookups"],
};

const n = (v: number, [one, many]: [string, string]) => `${v.toLocaleString()} ${v === 1 ? one : many}`;

function sinceLabel(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/** The right-hand figure on a working service: credits left, else today's use, else when it last worked. */
function metaOf(s: ServiceView): { text: string; low: boolean } {
  if (s.status === "off") return { text: "not connected", low: false };
  if (s.credits && s.credits.left != null) {
    const left = s.credits.unit === "USD" ? `$${s.credits.left.toFixed(2)}` : s.credits.left.toLocaleString();
    return { text: `${left} ${s.credits.unit === "USD" ? "left" : "credits left"}`, low: s.credits.low };
  }
  const u = UNITS[s.id];
  if (s.spend && (s.spend.today || s.spend.month)) return { text: `${s.spend.today.toLocaleString()} credits spent today, ${s.spend.month.toLocaleString()} this month`, low: false };
  if (u && s.usage.calls) return { text: `${n(s.usage.calls, u)} today`, low: false };
  if (s.lastOkAt) return { text: `worked ${ago(s.lastOkAt)}`, low: false };
  return { text: "", low: false };
}

/* ------------------------------ credit spend ------------------------------ */

const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthName = () => new Date().toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/**
 * Credits going out on a paid service: a live "spending now" marker, the last
 * 14 days as bars (today on the right), today / 7 days / this month, and how
 * long the balance lasts at this pace.
 */
function SpendStrip({ s }: { s: ServiceView }) {
  const sp = s.spend;
  if (!sp) return null;
  const max = Math.max(1, ...sp.days.map((d) => d.units));
  const out = s.kind === "credits" && s.status === "down";
  const [one, many] = sp.what;
  const unit = (v: number) => (v === 1 ? one : many);
  const left = s.credits?.left;
  return (
    <div className={cn("sv-spend", out && "out")}>
      <div className="hd">
        <span className={cn("now", sp.active && !out && "on")}>
          <i aria-hidden />
          {out ? "Stopped: no credits to spend" : sp.active ? "Spending credits now" : sp.lastAt ? `Last credit spent ${ago(sp.lastAt)}` : "No credits spent yet"}
        </span>
        {sp.perDay > 0 && (
          <span className={cn("last", sp.daysLeft != null && left != null && left > 0 && sp.daysLeft <= 3 && "low")}>
            ~{sp.perDay.toLocaleString()} a day
            {sp.daysLeft != null && left != null && left > 0
              ? sp.daysLeft < 1
                ? " · runs out today at this pace"
                : ` · lasts ~${sp.daysLeft.toLocaleString()} day${sp.daysLeft === 1 ? "" : "s"}`
              : ""}
          </span>
        )}
      </div>
      <div className="bars" role="img" aria-label={`${sp.days.map((d) => `${dayName(d.day)}: ${d.units}`).join(", ")}`}>
        {sp.days.map((d, i) => (
          <span key={d.day} className={cn(i === sp.days.length - 1 && "td", !d.units && "z")} title={`${dayName(d.day)}: ${d.units.toLocaleString()} ${unit(d.units)}`}>
            <i style={{ height: d.units ? `${Math.max(8, Math.round((d.units / max) * 100))}%` : undefined }} />
          </span>
        ))}
      </div>
      <div className="axis" aria-hidden>
        <span>{new Date(`${sp.days[0].day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
        <span>today</span>
      </div>
      <div className="nums">
        <span>
          <b>{sp.today.toLocaleString()}</b> today
        </span>
        <span>
          <b>{sp.week.toLocaleString()}</b> last 7 days
        </span>
        <span>
          <b>{sp.month.toLocaleString()}</b> in {monthName()}
        </span>
        <span className="u">{s.id === "anymail" ? "1 credit per address, 2 per decision maker" : `1 credit per ${one}`}</span>
      </div>
    </div>
  );
}

/* --------------------------------- card --------------------------------- */

export function ServicesCard({ onChanged }: { onChanged?: () => void }) {
  const health = useHealth();
  const [busy, setBusy] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const cardRef = useRef<HTMLDivElement>(null);

  // "See the service" on a Needs-you card or the problem bar: scroll to it.
  useEffect(() => {
    const go = (id: string) => {
      const target = id === "ai" ? "gemini" : id;
      const el = rowRefs.current.get(target) || cardRef.current;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlash(target);
      setTimeout(() => setFlash(null), 1800);
      try {
        sessionStorage.removeItem("dnaFocusService");
      } catch {
        /* private mode */
      }
    };
    const h = (e: Event) => go(String((e as CustomEvent).detail || ""));
    window.addEventListener(SERVICE_FOCUS_EVENT, h);
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem("dnaFocusService");
    } catch {
      pending = null;
    }
    if (pending && health) setTimeout(() => go(pending as string), 250);
    return () => window.removeEventListener(SERVICE_FOCUS_EVENT, h);
  }, [!!health]);

  async function checkNow() {
    setBusy("check");
    try {
      const v = await healthApi.check();
      setHealth(v);
      onChanged?.();
      const bad = v.problems.filter((p) => p.tone === "bad").length;
      toast(bad ? `Checked. ${bad} service problem${bad === 1 ? "" : "s"} still stop${bad === 1 ? "s" : ""} the work.` : "Checked. Every connected service answered.", bad ? "error" : "success");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  }

  async function retry(id: string) {
    setBusy(`retry:${id}`);
    try {
      const r = await healthApi.retry(id);
      setHealth(r.view);
      onChanged?.();
      toast(r.released ? `Checked. ${r.released} waiting lead${r.released === 1 ? " goes" : "s go"} back in line for the next pass (within a minute).` : "Checked.", "success");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  }

  if (!health) {
    return (
      <div ref={cardRef}>
        <div className="db-h">
          <h2>Services</h2>
        </div>
        <div className="db-sk h-[180px]" />
      </div>
    );
  }

  const bad = health.problems.filter((p) => p.tone === "bad");
  const connected = health.services.filter((s) => s.configured && s.id !== "anymail_cap");
  const working = connected.filter((s) => s.status === "ok" || s.status === "unknown").length;
  return (
    <div ref={cardRef} id="services">
      <div className="db-h">
        <h2>Services</h2>
        <div className="flex items-center gap-3">
          <span className="aside">checked {ago(health.generatedAt)}</span>
          <button type="button" onClick={checkNow} disabled={busy === "check"} className="text-[12px] font-semibold text-accent hover:underline disabled:opacity-60">
            {busy === "check" ? "Checking…" : "Check now"}
          </button>
        </div>
      </div>
      {bad.length > 0 ? (
        <div className="sv-sum" data-tone="bad">
          <span className="sv-led" data-tone="bad" />
          <span>
            <b>
              {bad.length} problem{bad.length === 1 ? "" : "s"} stop{bad.length === 1 ? "s" : ""} leads or sending:
            </b>{" "}
            {bad.map((p) => p.label).join(", ")}
          </span>
        </div>
      ) : health.problems.length > 0 ? (
        <div className="sv-sum" data-tone="warn">
          <span className="sv-led" data-tone="warn" />
          <span>
            <b>Working, with a warning:</b> {health.problems.map((p) => p.title).join(" · ")}
          </span>
        </div>
      ) : (
        <p className="mb-2 text-[12.5px] text-muted">
          {working} of {connected.length} connected service{connected.length === 1 ? "" : "s"} working. Out of credits, a rejected key or an outage shows here the moment
          a call fails.
        </p>
      )}
      <div className="sv-list">
        {health.services.map((s) => (
          <ServiceRow
            key={s.id}
            s={s}
            flash={flash === s.id}
            busy={busy === `retry:${s.id}`}
            onRetry={() => retry(s.id)}
            refFn={(el) => {
              if (el) rowRefs.current.set(s.id, el);
              else rowRefs.current.delete(s.id);
            }}
          />
        ))}
      </div>
    </div>
  );
}

function ServiceRow({ s, flash, busy, onRetry, refFn }: { s: ServiceView; flash: boolean; busy: boolean; onRetry: () => void; refFn: (el: HTMLDivElement | null) => void }) {
  const problem = s.configured && (s.status === "down" || s.status === "degraded");
  // Paid services: the strip below shows what was spent; the corner keeps only the balance.
  const meta = s.spend && s.configured && s.credits?.left == null ? { text: "", low: false } : metaOf(s);
  const tone = !s.configured ? "muted" : s.tone;
  const canRetry = problem && s.id !== "mail_accounts" && s.id !== "web" && s.id !== "gemini_search";
  return (
    <div ref={refFn} className={cn("sv-row", flash && "flash")} data-tone={problem ? tone : undefined}>
      <span className="sv-led" data-tone={tone} aria-hidden />
      <div className="nm">
        <b>{s.label}</b>
        <em>{s.headline}</em>
      </div>
      <span className={cn("meta", meta.low && "low")} title={s.credits?.label}>
        {meta.text}
      </span>
      {!problem && <div className="role">{s.role}</div>}
      {problem && (
        <div className="sv-box">
          {s.impact && <div className="imp">{s.impact.text}</div>}
          {s.fallback && <div className={s.impact ? "adv" : ""}>{s.fallback}</div>}
          {s.message && (
            <div className="said">
              {s.label} said: {s.message}
            </div>
          )}
          {s.advice && <div className="adv">{s.advice}</div>}
          <div className="when">
            {[s.since && `Since ${sinceLabel(s.since)}`, s.fails > 1 && `${s.fails.toLocaleString()} failed calls in a row`, s.lastOkAt && `last worked ${ago(s.lastOkAt)}`].filter(Boolean).join(" · ")}
          </div>
          {(canRetry || s.console || s.id === "mail_accounts") && (
            <div className="acts">
              {canRetry && (
                <Button size="sm" variant="outline" loading={busy} onClick={onRetry}>
                  Check again
                </Button>
              )}
              {s.id === "mail_accounts" && (
                <Button size="sm" variant="outline" onClick={() => goTab("mailboxes")}>
                  Open Mailboxes
                </Button>
              )}
              {(s.kind === "key" || s.id === "anymail_cap") && s.id !== "mail_accounts" && (
                <Button size="sm" variant="ghost" onClick={() => goTab("agent")}>
                  Agent → Connections
                </Button>
              )}
              {s.console && (
                <a href={s.console.url} target="_blank" rel="noreferrer">
                  {s.console.label} ↗
                </a>
              )}
            </div>
          )}
        </div>
      )}
      {s.configured && <SpendStrip s={s} />}
    </div>
  );
}

/* --------------------------------- bar --------------------------------- */

/** Red bar under the tabs on every tab but the Dashboard (which has its own cards). */
export function ServiceProblemBar({ hidden }: { hidden?: boolean }) {
  const health = useHealth();
  const bad = (health?.problems || []).filter((p) => p.tone === "bad");
  if (hidden || !bad.length) return null;
  const first = bad[0];
  const lead = first.count ? ` · ${first.count.toLocaleString()} waiting` : "";
  return (
    <div className="sv-bar db-in" role="alert">
      <span className="sv-led" data-tone="bad" aria-hidden />
      <div className="txt">
        <b>{first.title}</b>
        <span>
          {lead}
          {bad.length > 1 ? ` · and ${bad.length - 1} more problem${bad.length === 2 ? "" : "s"} (${bad
            .slice(1)
            .map((p) => p.label)
            .join(", ")})` : ""}
          . Leads or sending are held up until it's fixed.
        </span>
      </div>
      <button
        type="button"
        onClick={() => {
          goTab("dashboard");
          focusService(first.service);
        }}
      >
        See what's wrong
      </button>
    </div>
  );
}

/* ---------------------------- agent key line ---------------------------- */

/** Status of one service under its key (Agent → Connections). */
export function ServiceStatusLine({ id }: { id: string }) {
  const health = useHealth();
  const s = health?.services.find((x) => x.id === id);
  if (!s || !s.configured) return null;
  const problem = s.status === "down" || s.status === "degraded";
  const meta = metaOf(s);
  const cls = problem ? (s.tone === "bad" ? "bad" : "warn") : "";
  return (
    <div className={cn("sv-line", cls)}>
      <span className="sv-led" data-tone={s.tone} aria-hidden />
      <div className="min-w-0">
        <b>{problem ? s.headline : s.status === "unknown" ? "Not used yet" : "Working"}</b>
        {problem && s.since ? ` since ${sinceLabel(s.since)}` : ""}
        {!problem && meta.text ? ` · ${meta.text}` : ""}
        {!problem && s.credits?.left != null && s.spend?.today ? ` · ${s.spend.today.toLocaleString()} spent today` : ""}
        {!problem && s.spend?.active ? " · spending now" : ""}
        {problem && s.fallback ? ` · ${s.fallback}` : ""}
        {problem && s.message && <span className="said">{s.message}</span>}
        {problem && s.impact && <span className="mt-0.5 block">{s.impact.text}</span>}
      </div>
    </div>
  );
}

/** After a key test or save, the health picture may have changed. */
export const refreshServiceHealth = () => refreshHealth();
