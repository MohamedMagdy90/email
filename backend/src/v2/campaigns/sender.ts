// Step 9-10 — push approved leads into one Instantly campaign per campaign and
// keep it in sync. The copy travels in lead custom variables; the campaign is
// plain text with no open/link tracking, stops on reply and sends only from
// mailboxes the Mailboxes module says are ready (ramping / active).
import { q, nowIso } from "../../db";
import { logEvent, parseJson, todayUtc } from "../events";
import * as inst from "../instantly";
import { getAgentSettings } from "../agent-settings";
import { suppressionReason } from "./suppression";
import { marketOf } from "../targeting/market";
import { sequenceFor } from "../sequences/store";
import { syncCampaignDaily } from "../dashboard/daily";
import { applyLearning } from "../targeting/learning";
import { stepsFromSettings, type SequenceStep } from "../sequences/model";
import { SIG_MARKER, SIG_VERSION, cleanCopy, displayFirstName, instantlyBody, senderNames } from "./signature";
import type { CampaignSettings, CampaignStatsT, ProspectEmails, Row } from "./types";

export async function sendableMailboxes(): Promise<{ email: string; dailyLimit: number }[]> {
  const mod = await import("../mailboxes/service").catch(() => null);
  if (!mod?.getSendableMailboxes) return [];
  try {
    return await mod.getSendableMailboxes();
  } catch {
    return [];
  }
}

const html = (s: string) =>
  String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");

function scheduleFor(settings: CampaignSettings, country: string | null): inst.CampaignSchedule {
  return {
    name: "Work hours",
    timing: { from: settings.sendWindow.from, to: settings.sendWindow.to },
    days: inst.workDaysForCountry(country),
    timezone: inst.timezoneForCountry(country),
  };
}

/**
 * The Instantly sequence for our steps: each step's copy travels in the lead's custom variables.
 *
 * Instantly's `delay` is the wait AFTER a step, before the NEXT one (API spec: "the delay
 * value before sending the NEXT email"). Our `delayDays` is the wait BEFORE a step. So step
 * i carries step i+1's delayDays, and the last step carries 0. Until 2026-11-26 the first
 * step was sent with delay 0, so Instantly sent follow-up 1 minutes after the first email.
 */
export function instantlySteps(seq: SequenceStep[], signature: SignatureAgent | null = null): inst.CreateCampaignInput["sequences"][0]["steps"] {
  return seq.map((s, i) => {
    const next = seq[i + 1];
    const delay = next ? Math.max(1, Math.round(Number(next.delayDays) || 3)) : 0;
    const subject = i === 0 ? "{{subject_1}}" : s.newThread ? `{{subject_${i + 1}}}` : "";
    // With `signature`: the copy, then the SENDING mailbox's name (Instantly fills
    // {{sendingAccountName}}) and the company, so the name always matches the From.
    return { type: "email", delay, delay_unit: "days", variants: [{ subject, body: instantlyBody(i, signature) }] };
  }) as inst.CreateCampaignInput["sequences"][0]["steps"];
}

type SignatureAgent = { companyName: string; website: string };

/** Does this campaign's Instantly template add the signature (so the copy must not carry one)? */
export const hasSignatureTemplate = (c: Row) => Number(parseJson<any>(c.stats_json, {})?.[SIG_MARKER]) >= SIG_VERSION;

/** The signature for a campaign's Instantly template, or null while its leads still carry their own. */
export async function signatureFor(c: Row): Promise<SignatureAgent | null> {
  if (!hasSignatureTemplate(c)) return null;
  const a = await getAgentSettings();
  return { companyName: a.companyName, website: a.website };
}

async function markSignature(campaignId: string) {
  const row = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [campaignId]))[0];
  const stats = parseJson<any>(row?.stats_json, {}) || {};
  stats[SIG_MARKER] = SIG_VERSION;
  await q(`UPDATE campaigns SET stats_json = ? WHERE id = ?`, [JSON.stringify(stats), campaignId]);
}

/** Lead custom variables for a set of steps. */
function copyVars(steps: { subject: string; body: string }[], seq: SequenceStep[]): Record<string, string> {
  const vars: Record<string, string> = { subject_1: steps[0].subject, body_1: html(steps[0].body) };
  for (let i = 1; i < seq.length && i < steps.length; i++) {
    vars[`body_${i + 1}`] = html(steps[i].body);
    if (seq[i].newThread) vars[`subject_${i + 1}`] = steps[i].subject || "";
  }
  return vars;
}

/**
 * Move an Instantly campaign to signatures added by Instantly in the sending
 * mailbox's name. In order, so nobody gets two signatures or none:
 *   1. every lead still in the sequence gets its copy back WITHOUT the AI's
 *      sign-off (and with a properly capitalised greeting)
 *   2. only when all of them were updated, the step template gains the signature
 * A lead that couldn't be updated leaves the template as it was; it's retried.
 */
export async function repairSignatures(only?: string): Promise<{ fixed: number; leads: number; errors: string[] }> {
  const errors: string[] = [];
  let fixed = 0;
  let leadsDone = 0;
  if (!(await inst.instantlyConfigured())) return { fixed, leads: 0, errors };
  const agent = await getAgentSettings();
  const names = await senderNames(agent);
  const rows = await q(`SELECT id, name, instantly_campaign_id, stats_json FROM campaigns WHERE instantly_campaign_id IS NOT NULL${only ? " AND id = ?" : ""}`, only ? [only] : []);
  for (const c of rows) {
    if (hasSignatureTemplate(c)) continue;
    try {
      const seq = (await sequenceFor(String(c.id))).steps;
      const leads = await q(
        `SELECT id, instantly_lead_id, email_json, full_name, first_name, last_step FROM prospects
          WHERE campaign_id = ? AND instantly_lead_id IS NOT NULL AND stage IN ('queued','sent') AND email_json IS NOT NULL`,
        [c.id]
      );
      let failed = 0;
      for (const p of leads) {
        const emails = parseJson<ProspectEmails | null>(p.email_json, null);
        if (!emails?.steps?.length) continue;
        const first = displayFirstName(p.full_name, p.first_name);
        const steps = emails.steps.map((s) => ({ ...s, body: cleanCopy(s.body, { names, companyNames: [agent.companyName], first }) }));
        try {
          // Every remaining step goes back to Instantly; sent steps are history, harmless to update.
          await inst.patchLead(String(p.instantly_lead_id), { custom_variables: copyVars(steps, seq), ...(first ? { first_name: first } : {}) });
          await q(`UPDATE prospects SET email_json = ?, updated_at = ? WHERE id = ?`, [JSON.stringify({ ...emails, steps }), nowIso(), p.id]);
          leadsDone++;
        } catch (e: any) {
          failed++;
          if (errors.length < 3) errors.push(`${c.name}: lead ${p.id}: ${String(e?.message || e).slice(0, 160)}`);
        }
      }
      if (failed) {
        await logEvent("send", `Couldn't update ${failed} lead(s) in Instantly to the new signature yet; the old signatures stay until they're all updated (tried again later).`, { level: "warn", campaignId: String(c.id) });
        continue;
      }
      await inst.patchCampaign(String(c.instantly_campaign_id), { sequences: [{ steps: instantlySteps(seq, { companyName: agent.companyName, website: agent.website }) }] });
      await markSignature(String(c.id));
      fixed++;
      await logEvent(
        "send",
        `Emails in "${c.name}" are now signed by the mailbox that sends them (Instantly's sender name) with "${agent.companyName}" under it. ${leads.length ? `${leads.length} lead(s) already in Instantly were updated: their remaining emails lost the AI's sign-off, so nobody gets two signatures.` : ""}`.trim(),
        { level: "success", campaignId: String(c.id) }
      );
    } catch (e: any) {
      errors.push(`${c.name}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  return { fixed, leads: leadsDone, errors };
}

/** Marker in stats_json: the Instantly campaign's sequence has the corrected delays. */
const DELAYS_FIXED = "stepDelaysFixed";

/**
 * Re-send the sequence to Instantly campaigns created before the delay fix, so their
 * follow-ups wait the right number of days. Once per campaign; retried until it works.
 * Runs before a campaign is resumed and when the worker starts.
 */
export async function repairInstantlyDelays(only?: string): Promise<{ fixed: number; errors: string[] }> {
  const errors: string[] = [];
  let fixed = 0;
  if (!(await inst.instantlyConfigured())) return { fixed, errors };
  const rows = await q(`SELECT id, name, instantly_campaign_id, stats_json FROM campaigns WHERE instantly_campaign_id IS NOT NULL${only ? " AND id = ?" : ""}`, only ? [only] : []);
  for (const c of rows) {
    const stats = parseJson<any>(c.stats_json, {}) || {};
    if (stats[DELAYS_FIXED]) continue;
    try {
      const seq = await sequenceFor(String(c.id));
      const steps = instantlySteps(seq.steps, await signatureFor(c));
      await inst.patchCampaign(String(c.instantly_campaign_id), { sequences: [{ steps }] });
      const fresh = parseJson<any>((await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [c.id]))[0]?.stats_json, {}) || {};
      fresh[DELAYS_FIXED] = nowIso();
      await q(`UPDATE campaigns SET stats_json = ? WHERE id = ?`, [JSON.stringify(fresh), c.id]);
      const waits = steps.slice(0, -1).map((s: any) => `${s.delay} day${s.delay === 1 ? "" : "s"}`).join(", then ");
      await logEvent("send", `Fixed the follow-up timing in Instantly for "${c.name}": ${waits ? `follow-ups now wait ${waits}` : "single email"}. Before this, Instantly sent follow-up 1 minutes after the first email.`, { level: "warn", campaignId: String(c.id) });
      fixed++;
    } catch (e: any) {
      errors.push(`${c.name}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  return { fixed, errors };
}

export function instantlyPayload(
  c: Row,
  settings: CampaignSettings,
  country: string | null,
  mailboxes: { email: string; dailyLimit: number }[],
  seq?: SequenceStep[],
  signature: SignatureAgent | null = null
): inst.CreateCampaignInput {
  const steps = instantlySteps(seq?.length ? seq : stepsFromSettings(settings.followUps, settings.followUpDelays), signature);
  return {
    name: `${c.name} · DNA`,
    campaign_schedule: { schedules: [scheduleFor(settings, country)] },
    sequences: [{ steps }],
    email_list: mailboxes.map((m) => m.email),
    daily_limit: Math.max(1, mailboxes.reduce((n, m) => n + m.dailyLimit, 0)),
    text_only: true,
    first_email_text_only: true,
    link_tracking: false,
    open_tracking: false,
    stop_on_reply: true,
    stop_on_auto_reply: false,
    stop_for_company: true,
    insert_unsubscribe_header: true,
    prioritize_new_leads: false,
    allow_risky_contacts: false,
    match_lead_esp: false,
  };
}

/**
 * The country whose schedule the Instantly campaign uses (one schedule per
 * campaign): where most of the leads that are going out are, else the first
 * country of the target market.
 */
export async function campaignCountry(campaignId: string): Promise<string | null> {
  const top = (
    await q(
      `SELECT co.country AS country, CAST(count(*) AS INTEGER) AS n FROM prospects p JOIN companies co ON co.id = p.company_id
        WHERE p.campaign_id = ? AND p.stage IN ('written','approved','queued','sent') AND co.country IS NOT NULL
        GROUP BY co.country ORDER BY n DESC LIMIT 1`,
      [campaignId]
    )
  )[0];
  if (top?.country) return String(top.country);
  const c = (await q(`SELECT kind, targeting_json FROM campaigns WHERE id = ?`, [campaignId]))[0];
  if (c) return marketOf(c).countries[0] || null;
  const seg = (await q(`SELECT countries_json FROM segments WHERE campaign_id = ? AND enabled = 1 ORDER BY created_at LIMIT 1`, [campaignId]))[0];
  return parseJson<string[]>(seg?.countries_json, [])[0] || null;
}

/** Create the Instantly campaign on first use; keep its mailbox list current. */
export async function ensureInstantlyCampaign(c: Row, settings: CampaignSettings, mailboxes: { email: string; dailyLimit: number }[]): Promise<string> {
  const emails = mailboxes.map((m) => m.email).sort();
  if (c.instantly_campaign_id) {
    const prev = parseJson<string[]>(parseJson<any>(c.stats_json, {})?.mailboxes, []).sort();
    if (prev.join(",") !== emails.join(",")) {
      await inst.patchCampaign(c.instantly_campaign_id, { email_list: emails, daily_limit: Math.max(1, mailboxes.reduce((n, m) => n + m.dailyLimit, 0)) });
      await saveMailboxSet(c.id, emails);
    }
    return String(c.instantly_campaign_id);
  }
  const seq = await sequenceFor(String(c.id));
  const agent = await getAgentSettings();
  // New campaigns are signed by Instantly in the sending mailbox's name from the start.
  const created = await inst.createCampaign(instantlyPayload(c, settings, await campaignCountry(c.id), mailboxes, seq.steps, { companyName: agent.companyName, website: agent.website }));
  await q(`UPDATE campaigns SET instantly_campaign_id = ?, instantly_status = ?, updated_at = ? WHERE id = ?`, [created.id, created.status ?? 0, nowIso(), c.id]);
  await saveMailboxSet(c.id, emails);
  await markDelaysFixed(c.id); // created with the corrected step delays
  await markSignature(c.id);
  c.stats_json = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [c.id]))[0]?.stats_json;
  await logEvent("send", `Created the Instantly campaign "${c.name} · DNA" with ${emails.length} sending mailbox(es).`, { campaignId: c.id });
  c.instantly_campaign_id = created.id;
  // Instantly creates campaigns as drafts; ours is already running.
  if (c.status === "active") await setInstantlyRunning(c, true);
  return created.id;
}

async function markDelaysFixed(campaignId: string) {
  const row = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [campaignId]))[0];
  const stats = parseJson<any>(row?.stats_json, {}) || {};
  stats[DELAYS_FIXED] = nowIso();
  await q(`UPDATE campaigns SET stats_json = ? WHERE id = ?`, [JSON.stringify(stats), campaignId]);
}

async function saveMailboxSet(campaignId: string, emails: string[]) {
  const row = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [campaignId]))[0];
  const stats = parseJson<any>(row?.stats_json, {}) || {};
  stats.mailboxes = JSON.stringify(emails);
  await q(`UPDATE campaigns SET stats_json = ? WHERE id = ?`, [JSON.stringify(stats), campaignId]);
}

export async function queuedToday(campaignId: string): Promise<number> {
  const r = (await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE campaign_id = ? AND queued_at >= ?`, [campaignId, `${todayUtc()}T00:00:00.000Z`]))[0];
  return Number(r?.n) || 0;
}

/** Push approved prospects. Returns how many were queued and why anything waited. */
export async function pushApproved(c: Row, settings: CampaignSettings): Promise<{ queued: number; notes: string[] }> {
  const notes: string[] = [];
  const waiting = (await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE campaign_id = ? AND stage = 'approved'`, [c.id]))[0];
  if (!Number(waiting?.n)) return { queued: 0, notes };
  if (!(await inst.instantlyConfigured())) return { queued: 0, notes: ["Approved emails are waiting: connect Instantly in the Agent tab to start sending."] };
  const mailboxes = await sendableMailboxes();
  if (!mailboxes.length) return { queued: 0, notes: ["Approved emails are waiting for a sending mailbox: mailboxes are still warming up (see the Mailboxes tab)."] };
  const capacity = mailboxes.reduce((n, m) => n + m.dailyLimit, 0);
  const limit = Math.min(settings.dailyNewLeads, capacity) - (await queuedToday(c.id));
  if (limit <= 0) return { queued: 0, notes: [`Today's limit of ${Math.min(settings.dailyNewLeads, capacity)} new leads is reached; the rest go out tomorrow.`] };

  let campaignId: string;
  try {
    campaignId = await ensureInstantlyCampaign(c, settings, mailboxes);
  } catch (e: any) {
    const msg = `Instantly refused the campaign: ${String(e?.message || e).slice(0, 200)}`;
    await q(`UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?`, [msg, nowIso(), c.id]);
    await logEvent("send", msg, { level: "warn", campaignId: c.id });
    return { queued: 0, notes: [msg] };
  }

  // The template must sign before new copy (which carries no sign-off) goes in:
  // move the campaign over first, and hold the leads if that didn't work.
  if (!hasSignatureTemplate(c)) {
    const r = await repairSignatures(String(c.id));
    c.stats_json = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [c.id]))[0]?.stats_json;
    if (!hasSignatureTemplate(c)) return { queued: 0, notes: [`Approved emails wait until Instantly signs them in the sending mailbox's name: ${r.errors[0] || "the update didn't go through yet"}.`] };
  }
  const agentNow = await getAgentSettings();
  const policy = agentNow.sending;
  const names = await senderNames(agentNow);
  const seq = (await sequenceFor(String(c.id))).steps;
  const todayCatchAll = Number((await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE campaign_id = ? AND queued_at >= ? AND catch_all = 1`, [c.id, `${todayUtc()}T00:00:00.000Z`]))[0]?.n) || 0;
  const todayAll = await queuedToday(c.id);
  const rows = await q(
    // Quota split: leads from Scaling segments go out first, then Working, then Testing.
    `SELECT p.*, co.name AS co_name, co.domain AS co_domain FROM prospects p LEFT JOIN companies co ON co.id = p.company_id LEFT JOIN segments sg ON sg.id = p.segment_id
      WHERE p.campaign_id = ? AND p.stage = 'approved'
      ORDER BY CASE sg.status WHEN 'scaling' THEN 0 WHEN 'working' THEN 1 ELSE 2 END, p.approved_at, p.created_at LIMIT ?`,
    [c.id, limit * 2]
  );
  const batch: { p: Row; lead: inst.NewLead }[] = [];
  let catchAll = todayCatchAll;
  const now = nowIso();
  for (const p of rows) {
    if (batch.length >= limit) break;
    const reason = await suppressionReason(String(p.email), c.id, String(p.id));
    if (reason) {
      await q(`UPDATE prospects SET stage = 'skipped', skipped_from = 'approved', stage_reason = ?, stage_changed_at = ?, updated_at = ? WHERE id = ?`, [`Not sent: ${reason}`, now, now, p.id]);
      continue;
    }
    if (Number(p.catch_all) === 1) {
      const total = todayAll + batch.length + 1;
      if ((catchAll + 1) / total > policy.maxCatchAllShare && total > 1) continue; // waits for a later batch
      catchAll++;
    }
    const emails = parseJson<ProspectEmails | null>(p.email_json, null);
    if (!emails?.steps?.length) continue;
    // Copy written for an older, shorter sequence would leave Instantly an empty step: rewrite it first.
    if (emails.steps.length < seq.length) {
      await q(`UPDATE prospects SET stage = 'verified', email_json = NULL, written_at = NULL, approved_at = NULL, stage_reason = ?, stage_changed_at = ?, updated_at = ? WHERE id = ?`, [
        `Written for an older version of the sequence (${emails.steps.length} of ${seq.length} steps); rewriting it`,
        now,
        now,
        p.id,
      ]);
      continue;
    }
    // Instantly adds the signature: copy written before that (with the AI's own sign-off) is cleaned.
    const first = displayFirstName(p.full_name, p.first_name);
    const clean = emails.steps.map((s) => ({ subject: s.subject, body: cleanCopy(s.body, { names, companyNames: [agentNow.companyName], first }) }));
    if (clean.some((s, i) => s.body !== emails.steps[i].body)) {
      await q(`UPDATE prospects SET email_json = ? WHERE id = ?`, [JSON.stringify({ ...emails, steps: emails.steps.map((s, i) => ({ ...s, body: clean[i].body })) }), p.id]);
    }
    const vars = copyVars(clean, seq);
    batch.push({
      p,
      lead: {
        email: String(p.email),
        first_name: first || p.first_name || undefined,
        last_name: p.last_name || undefined,
        company_name: p.co_name || p.co_domain || undefined,
        job_title: p.title || undefined,
        website: p.co_domain ? `https://${p.co_domain}` : undefined,
        custom_variables: vars,
      },
    });
  }
  if (!batch.length) {
    if (rows.length) notes.push("Approved leads are waiting so catch-all addresses stay under the daily share set in the Agent settings.");
    return { queued: 0, notes };
  }

  let res: inst.AddLeadsResult;
  try {
    res = await inst.addLeads(campaignId, batch.map((b) => b.lead));
  } catch (e: any) {
    const msg = `Instantly didn't accept the leads: ${String(e?.message || e).slice(0, 200)}`;
    await q(`UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?`, [msg, nowIso(), c.id]);
    await logEvent("send", msg, { level: "warn", campaignId: c.id });
    return { queued: 0, notes: [msg] };
  }
  const created = new Map<string, string>();
  for (const cl of res.created_leads || []) {
    const b = batch[cl.index];
    const email = String(cl.email || b?.lead.email || "").toLowerCase();
    if (email) created.set(email, cl.id);
  }
  let queued = 0;
  for (const b of batch) {
    const id = created.get(String(b.lead.email).toLowerCase());
    if (id) {
      queued++;
      await q(`UPDATE prospects SET stage = 'queued', stage_reason = ?, instantly_lead_id = ?, queued_at = ?, stage_changed_at = ?, updated_at = ?, last_error = NULL WHERE id = ?`, ["In the Instantly campaign, waiting for its send slot", id, now, now, now, b.p.id]);
    } else {
      const why = res.in_blocklist ? "Instantly's block list or an existing lead in the workspace" : "Instantly skipped it (duplicate or invalid)";
      await q(`UPDATE prospects SET stage = 'skipped', skipped_from = 'approved', stage_reason = ?, stage_changed_at = ?, updated_at = ? WHERE id = ?`, [`Not sent: ${why}`, now, now, b.p.id]);
    }
  }
  await q(`UPDATE campaigns SET last_error = NULL, updated_at = ? WHERE id = ?`, [now, c.id]);
  await logEvent("send", `Queued ${queued} lead(s) in Instantly${batch.length - queued ? `; ${batch.length - queued} skipped by Instantly` : ""}.`, { level: "success", campaignId: c.id });
  return { queued, notes };
}

/** Match our campaign state in Instantly (active <-> activate, paused/archived <-> pause). */
export async function setInstantlyRunning(c: Row, running: boolean): Promise<void> {
  if (!c.instantly_campaign_id || !(await inst.instantlyConfigured())) return;
  try {
    if (running) {
      // Never let Instantly send with the old (wrong) follow-up timing.
      const fix = await repairInstantlyDelays(String(c.id));
      if (fix.errors.length) throw new Error(`the follow-up timing couldn't be updated first (${fix.errors[0]}), so it stays paused`);
      await inst.activateCampaign(c.instantly_campaign_id);
    } else await inst.pauseCampaign(c.instantly_campaign_id);
    await q(`UPDATE campaigns SET instantly_status = ?, updated_at = ? WHERE id = ?`, [running ? 1 : 2, nowIso(), c.id]);
  } catch (e: any) {
    const msg = `Couldn't ${running ? "activate" : "pause"} the Instantly campaign: ${String(e?.message || e).slice(0, 200)}`;
    await q(`UPDATE campaigns SET last_error = ?, updated_at = ? WHERE id = ?`, [msg, nowIso(), c.id]);
    await logEvent("send", msg, { level: "warn", campaignId: c.id });
  }
}

/**
 * The lead's progress from Instantly's lead object. Instantly names the last
 * step by an opaque id, so the step NUMBER is worked out from the lead's own
 * delays: how many steps fit between the first send and the last execution
 * (Instantly skips weekends, so the real gap is only ever longer).
 * `email_replied_step` is zero-based.
 */
export function leadProgress(p: Row, l: any): { lastStep: number; lastStepAt: string | null; repliedStep: number | null } | null {
  const lastAt = String(l?.last_step_timestamp_executed || l?.status_summary?.lastStep?.timestamp_executed || l?.timestamp_last_contact || "") || null;
  const first = String(p.sent_at || l?.timestamp_last_contact || "") || null;
  const emails = parseJson<ProspectEmails | null>(p.email_json, null);
  const total = Math.max(1, emails?.steps?.length || 1);
  const rawReply = l?.email_replied_step;
  const repliedStep = rawReply === null || rawReply === undefined || rawReply === "" || !Number.isFinite(Number(rawReply)) ? (p.replied_step ?? null) : Math.min(total, Math.max(1, Number(rawReply) + 1));
  if (!lastAt && repliedStep == null) return null;
  let lastStep = Number(p.last_step) || (lastAt ? 1 : 0);
  if (lastAt && first) {
    const elapsed = (Date.parse(lastAt) - Date.parse(first)) / 86400000;
    let cum = 0;
    let k = 1;
    for (let i = 1; i < total; i++) {
      cum += Number(emails?.steps?.[i]?.delayDays) || 3;
      if (cum <= elapsed + 0.5) k = i + 1;
      else break;
    }
    lastStep = Math.max(lastStep, k);
  }
  if (repliedStep && repliedStep > lastStep) lastStep = repliedStep;
  return { lastStep: Math.min(total, lastStep), lastStepAt: lastAt || p.last_step_at || null, repliedStep };
}

/** Lead status -> sent / bounced / unsubscribed, campaign analytics -> stats. */
export async function syncCampaign(c: Row): Promise<void> {
  if (!c.instantly_campaign_id || !(await inst.instantlyConfigured())) return;
  const now = nowIso();
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const r = await inst.listCampaignLeads(c.instantly_campaign_id, after, 100);
    for (const l of r.items || []) {
      const email = String(l.email || "").toLowerCase();
      if (!email) continue;
      const p = (await q(`SELECT id, stage, segment_id, sent_at, email_json, last_step, last_step_at, replied_step FROM prospects WHERE campaign_id = ? AND lower(email) = ?`, [c.id, email]))[0];
      if (!p) continue;
      // Where the lead is in its sequence (Phase 7): last step executed + the step it replied to.
      const progress = leadProgress(p, l);
      if (progress) await q(`UPDATE prospects SET last_step = ?, last_step_at = ?, replied_step = ? WHERE id = ?`, [progress.lastStep, progress.lastStepAt, progress.repliedStep, p.id]);
      if (Number(l.status) === -1 && ["queued", "sent"].includes(p.stage)) {
        await q(`UPDATE prospects SET stage = 'bounced', stage_reason = 'Bounced in Instantly', stage_changed_at = ?, updated_at = ? WHERE id = ?`, [now, now, p.id]);
      } else if (Number(l.status) === -2 && ["queued", "sent"].includes(p.stage)) {
        await q(`UPDATE prospects SET stage = 'unsubscribed', stage_reason = 'Unsubscribed in Instantly', stage_changed_at = ?, updated_at = ? WHERE id = ?`, [now, now, p.id]);
      } else if (p.stage === "queued" && l.timestamp_last_contact) {
        await q(`UPDATE prospects SET stage = 'sent', stage_reason = 'First email sent', sent_at = ?, stage_changed_at = ?, updated_at = ? WHERE id = ?`, [String(l.timestamp_last_contact), now, now, p.id]);
        if (p.segment_id) await q(`UPDATE segments SET sent = sent + 1 WHERE id = ?`, [p.segment_id]);
      }
    }
    after = r.next_starting_after;
    if (!after || !(r.items || []).length) break;
  }
  const a = await inst.campaignAnalytics(c.instantly_campaign_id).catch(() => null);
  const positive = Number((await q(`SELECT CAST(count(*) AS INTEGER) AS n FROM prospects WHERE campaign_id = ? AND stage IN ('interested','meeting','won')`, [c.id]))[0]?.n) || 0;
  const row = (await q(`SELECT stats_json FROM campaigns WHERE id = ?`, [c.id]))[0];
  const prev = parseJson<any>(row?.stats_json, {}) || {};
  const num = (...vals: any[]) => {
    for (const v of vals) if (v !== undefined && v !== null && Number.isFinite(Number(v))) return Number(v);
    return null;
  };
  // A campaign can have sent through both engines (switched part-way): add our own sends.
  const instantlySent = num(a?.emails_sent_count, a?.contacted_count, prev.instantlySent, prev.sent) ?? 0;
  const stats: CampaignStatsT & { mailboxes?: string; instantlySent?: number } = {
    ...prev,
    instantlySent,
    sent: instantlySent + (Number(prev.ownSent) || 0),
    opened: null, // open tracking is off on purpose
    replies: num(a?.reply_count_unique, a?.reply_count, prev.replies) ?? 0,
    positive,
    bounced: num(a?.bounced_count, prev.bounced) ?? 0,
    updatedAt: now,
  };
  if (a?.campaign_status !== undefined) await q(`UPDATE campaigns SET instantly_status = ? WHERE id = ?`, [Number(a.campaign_status), c.id]);
  await q(`UPDATE campaigns SET stats_json = ?, updated_at = ? WHERE id = ?`, [JSON.stringify(stats), now, c.id]);
  // Daily numbers for the Dashboard's trend (Phase 8). Never blocks the sync.
  await syncCampaignDaily(c).catch((e) => logEvent("send", `Couldn't read Instantly's daily numbers: ${String(e?.message || e).slice(0, 160)}`, { level: "warn", campaignId: c.id }));
  // Segment replies / positives from our own prospect stages (the Inbox writes them).
  await q(
    `UPDATE segments SET
       replies = (SELECT CAST(count(*) AS INTEGER) FROM prospects p WHERE p.segment_id = segments.id AND p.stage IN ('replied','interested','meeting','won','lost','unsubscribed')),
       positive = (SELECT CAST(count(*) AS INTEGER) FROM prospects p WHERE p.segment_id = segments.id AND p.stage IN ('interested','meeting','won'))
     WHERE campaign_id = ?`,
    [c.id]
  );
  // The learning loop reads those numbers: Testing / Working / Scaling / Paused (Phase 9).
  await applyLearning(String(c.id)).catch((e) => console.error(`[learning] ${String(e?.message || e)}`));
}
