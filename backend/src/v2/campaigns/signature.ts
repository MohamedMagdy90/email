// Who signs an email, and how the greeting reads.
//
// The AI used to sign every email itself ("Bader Al Shayeb / DNA Systems."),
// but Instantly sends from whichever mailbox has room, so emails from
// m.magdy@ went out signed by Bader, and about one in five had no signature at
// all. Now the copy carries no sign-off, and the signature is added when the
// email goes out, in the name of the mailbox that sends it:
//   Instantly    the step template ends with {{sendingAccountName}} (Instantly's
//                own variable for the sending mailbox's name)
//   own engine   the mailbox's sender name, added by the send queue
//
// Greetings: names came from the address pattern code, which lowercases them,
// so 10 of the first 44 emails opened with "nadia," or "Hi yasser,".
import { q } from "../../db";
import type { AgentSettings } from "../agent-settings";

/** Bumped when the Instantly step template changes shape. */
export const SIG_VERSION = 1;
export const SIG_MARKER = "signatureTemplate";

const HONORIFIC = /^(mr|mrs|ms|miss|dr|eng|engr|prof|sheikh|shaikh|sh|hh|he|capt|col|gen)\.?$/i;

function titleCase(w: string): string {
  return w
    .split(/([-'])/)
    .map((p) => (p === "-" || p === "'" ? p : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
    .join("");
}

/**
 * The first name to greet: from the full name as written (not the lowercased
 * pattern name), without "Mr." / "Dr." / "Eng.", in proper case when the
 * source was all lower or all upper. Arabic names are kept as they are.
 */
export function displayFirstName(fullName: string | null | undefined, firstName?: string | null): string {
  const words = String(fullName || "")
    .replace(/[()"“”]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !HONORIFIC.test(w));
  let w = words[0] || String(firstName || "").trim();
  if (!w) return "";
  w = w.replace(/[.,;:]+$/, "");
  if (/[\u0600-\u06FF]/.test(w)) return w;
  // A lone initial ("A. Rahman"): the next word reads better.
  if (/^[a-z]\.?$/i.test(w) && words[1]) w = words[1];
  if (w === w.toLowerCase() || (w === w.toUpperCase() && w.length > 2)) return titleCase(w);
  return w;
}

/** "nadia," / "Hi yasser," on the first line -> "Nadia," / "Hi Yasser,". */
export function fixGreeting(body: string, first: string): string {
  if (!first || /[\u0600-\u06FF]/.test(first)) return body;
  const lines = body.split("\n");
  const i = lines.findIndex((l) => l.trim());
  if (i < 0) return body;
  const line = lines[i];
  if (line.split(/\s+/).length > 5) return body;
  const re = new RegExp(`(^|\\s)(${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=\\s*[,،!:]|\\s*$)`, "i");
  const m = re.exec(line);
  if (!m || m[2] === first) return body;
  lines[i] = line.replace(re, `${m[1]}${first}`);
  // A bare name line ("Nadia,") reads fine; a lowercased greeting word too.
  lines[i] = lines[i].replace(/^(hi|hello|dear)\b/, (g) => g.charAt(0).toUpperCase() + g.slice(1));
  return lines.join("\n");
}

const SIGN_OFF = /^(best( regards| wishes)?|kind regards|warm regards|warmest regards|regards|many thanks|thanks( again)?|thank you|cheers|sincerely|yours sincerely|yours truly|all the best|respectfully|مع (خالص )?(التحية|التحيات|الشكر|التقدير)|تحياتي|مع التقدير|وتفضلوا بقبول فائق الاحترام|شكرا(ً)?( لك| لكم| لوقتك| لوقتكم)?|مع الشكر)[\s,.!،]*$/i;

const norm = (s: string) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "");

/**
 * Remove a sign-off the AI added at the end: "Best regards", the sender's name,
 * the company name, a title line, the website. Only from the end, at most 5
 * lines, and never past real content.
 */
export function stripSignOff(body: string, names: string[], companyNames: string[] = []): string {
  const nameSet = new Set(names.map(norm).filter((n) => n.length >= 3));
  const companies = new Set(["dnasystems", "dnaerp", "dna", ...companyNames.map(norm)].filter(Boolean));
  const lines = body.replace(/\r/g, "").split("\n");
  let removed = 0;
  const isSig = (raw: string) => {
    const l = raw.trim();
    if (!l) return true;
    const n = norm(l);
    const short = l.length <= 50 && l.split(/\s+/).length <= 6 && !/[?]$/.test(l);
    if (SIGN_OFF.test(l)) return true;
    if (nameSet.has(n)) return true;
    if (companies.has(n)) return true;
    // "Bader Al Shayeb, DNA ERP" / "Sales Manager, DNA ERP" / "Bader | DNA Systems"
    if (short && [...companies].some((c) => c.length >= 6 && n.endsWith(c)) && !/[.!]\s*\S/.test(l.slice(0, -1))) return true;
    if (short && [...nameSet].some((x) => n.startsWith(x) && n.length - x.length <= 14)) return true;
    // A title line inside the signature block ("Sales Director").
    if (removed > 0 && short && /\b(manager|director|head|executive|sales|partner|founder|consultant|specialist|lead|officer)\b/i.test(l) && !/[.!]$/.test(l)) return true;
    // dna.systems / www.dna.systems / https://dna.systems
    if (/^(https?:\/\/)?(www\.)?[a-z0-9-]+\.(systems|com|net|sa|ae|qa)\/?$/i.test(l)) return true;
    return false;
  };
  while (lines.length && removed < 6 && isSig(lines[lines.length - 1])) {
    const l = lines.pop()!;
    if (l.trim()) removed++;
  }
  const out = lines.join("\n").trim();
  // Never strip a body down to nothing.
  return out.split(/\s+/).filter(Boolean).length >= 8 ? out : body.trim();
}

/** Every name that might sign an email: the agent's sender name and every mailbox's. */
export async function senderNames(agent?: AgentSettings | null): Promise<string[]> {
  const out = new Set<string>();
  if (agent?.senderName) out.add(agent.senderName);
  try {
    for (const m of await q(`SELECT first_name, last_name, sender_name FROM mailboxes`)) {
      const full = [m.first_name, m.last_name].filter(Boolean).join(" ").trim();
      if (full) out.add(full);
      if (m.sender_name) out.add(String(m.sender_name));
      if (m.first_name) out.add(String(m.first_name));
    }
  } catch {
    /* mailboxes not migrated */
  }
  // Variants the AI wrote: "Bader Al Shayeb" for "Bader AlShayeb".
  for (const n of [...out]) out.add(n.replace(/\bAl(?=[A-Z])/g, "Al "));
  return [...out];
}

const hostOf = (url: string) => {
  try {
    return new URL(/^https?:/i.test(url) ? url : `https://${url}`).host.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The lines under the sender's name: the company, and the website from the second email on (the first goes out without links). */
export function signatureTail(agent: Pick<AgentSettings, "companyName" | "website">, stepIndex: number): string[] {
  const out = [agent.companyName || "DNA ERP"];
  const host = hostOf(agent.website || "");
  if (stepIndex > 0 && host) out.push(host);
  return out;
}

/** Plain-text signature for an email sent from one of our own mailboxes. */
export function signatureText(name: string, agent: Pick<AgentSettings, "companyName" | "website">, stepIndex: number): string {
  return [name, ...signatureTail(agent, stepIndex)].filter(Boolean).join("\n");
}

/** The Instantly step template: the copy, then the sending mailbox's name and the company. */
export function instantlyBody(stepIndex: number, agent: Pick<AgentSettings, "companyName" | "website"> | null): string {
  const copy = `{{body_${stepIndex + 1}}}`;
  if (!agent) return copy;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `${copy}<br/><br/>{{sendingAccountName}}<br/>${signatureTail(agent, stepIndex).map(esc).join("<br/>")}`;
}

/** Copy ready to go out under a signature added at send time. */
export function cleanCopy(body: string, opts: { names: string[]; companyNames?: string[]; first?: string }): string {
  let b = stripSignOff(body, opts.names, opts.companyNames);
  if (opts.first) b = fixGreeting(b, opts.first);
  return b;
}
