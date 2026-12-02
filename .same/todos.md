# Service health + credit spend + review fixes (2026-12-01) — PUSHED a3fdd76 + e0bae30, RAILWAY DID NOT DEPLOY
PUSHED a3fdd76 13:10:51Z (fast-forward from f18fb68, 38 files; the 4 Same-preview frontend files left out; staged tree
built + booted in /tmp/stage: both tsc, vite build, 10 modules, /api/v2/health 401/200, byte-identical to the commit).
Railway posted NO status / deployment for it (both services) in 10 min; Railway + GitHub status pages all green.
e0bae30 (notes only, 13:21Z) pushed to re-send the push: still nothing at 13:26Z. Live = f18fb68 (bundle
index-MRy6tRyO.js), API healthy. Our gh token has no admin scope (can't see hooks / app installs); no Railway CLI/token.
- [ ] USER: Railway -> magnificent-rejoicing -> `email` + `easygoing-kindness` -> Deployments: does e0bae30 show?
      If not: Settings -> Source = MohamedMagdy90/email, branch main, auto-deploy on (reconnect GitHub if asked),
      then deploy the latest commit.
- [ ] After it deploys: statuses + live bundle has "Spending credits now"; Dashboard -> Services -> Check now.
- 2026-12-02 06:41Z: still live = f18fb68 (bundle index-MRy6tRyO.js, signed-in /api/v2/health 404, /api/v2/push 200).
  Container restarted again (.git re-cloned; working tree = e0bae30, nothing reverted). Retried with a third push
  (this notes update). backend/railway.json has no watchPatterns, so nothing in the repo makes Railway skip a push.
Env: snapshot restore again -> DB parked in `.same/corrupt-db-backup-27/`, .git re-cloned (origin main = f18fb68),
backend deps reinstalled, API `setsid nohup bun --watch src/index.ts` (log /tmp/api.log), web `bun run dev` (/tmp/web.log).
- [x] `v2/health/` (service + module): every outside service, recorded by the real calls (llm, instantly, verify, finder,
      free search); classify credits/key/plan/quota/rate/down; credits/key/plan/quota block at once, outages after 5 fails /
      30 min; impact counts (held leads); releaseHolds on recovery + 15-min canary; probes every 30 min; alerts (push kind
      "services") on new blocking problem + "works again"; Dashboard Needs-you + campaign blockers; GET/POST check/retry.
- [x] Frontend: `lib/v2/health.ts` shared store (60 s poll), `screens/shared/Services.tsx` (ServicesCard on the Dashboard,
      ServiceProblemBar on every other tab, ServiceStatusLine under keys in Agent), sv-* CSS.
- [x] CREDIT SPEND (this session): ServiceView.spend for No2Bounce + Anymail — today / 7 days / month, 14 daily bars,
      lastAt, active (< 15 min) = "Spending credits now", perDay, daysLeft. Exact from service_usage, floor from the work
      itself (email_verifications source no2bounce / finder_cache found credits; Anymail month from finder_usage), max per day.
      "Running low" also when the balance lasts <= 3 days at the 7-day pace (message says the pace). SpendStrip in each paid row.
- [x] FIX (this session): after a top-up the first working call cleared the outage but kept "0 credits left" -> a false
      "running low" until the next 30-min probe. Now a stored zero is dropped on a real success and the balance re-read at once.
- [x] Review fixes in the same change set: signature.ts (greeting names, AI sign-off stripped, Instantly signs with
      {{sendingAccountName}}; repairSignatures() rewrites live Instantly leads FIRST then the template, once per campaign,
      runs on worker start), writer checks (ZATCA/VAT per country, proof fit, vague subjects, filler), scoring prompt
      (10-500 staff, big/state < 45), size "prefer" one band away −5, roleAddresses "small", confirmed info@ ok,
      researchPerDay 60 -> 150, ICP defaults without 500+ / funding signals, own-engine queue signs per mailbox.
- [x] Tests: health 88/88 (test used non-existent domains -> MX check stopped before No2Bounce; fixed) · cp 48 · sq 46 ·
      db 58 · ld 45 · tg 73 · tg-results 48 · n2b 34 · ai-search 21 · finder 37 · quota 42 · push 49 · engine 121 = 710/710;
      both tsc; vite build. Screens: `.same/shots-tmp/spend-{ok2,out}-*.png` (demo API :3998 via `.same-test/spend-demo-seed.ts`
      [out], FRONTEND_DIST=/tmp/demo-dist), 0 page errors, 0 px overflow at 390.
- [x] USER OK'd the push. First boot on Railway rewrites the remaining copy of leads already in Instantly (signatures/names).
- [ ] After push: Dashboard -> Services -> Check now (reads No2Bounce's balance after the top-up).

# Why 0 replies + too few leads (read-only analysis of production, 2026-12-01)
687 found -> 44 emailed (6%): no decision maker 236 (34%) · fit < 60 167 (24%, ALL with the -10 "must" penalty, ~120 "too big
for the 1-50 band") · waiting on No2Bounce (no credit) 76 · off target 61 · directories 58. Research cap 60/day, used up within
~1 h after 00:00Z -> ~4 written/day (8,4,5,2,4) vs 44/day capacity. 4 of 5 segments exhausted (last has 6 searches left);
"(copy)" segment duplicates the original. Anymail = 39 of 44 addresses (cap ~9-10/day; billing-failed emails 12-22 Nov).
Replies: 44 people, 26 got email 1 in the last 3 days, only 15 had a follow-up. Emailed = mostly big firms (NAQEL, Bahri, BAFCO,
SOHAR Port, QDC, Takween, PIC); 20/44 logistics; fit 60-75 only. Copy: 10/44 lowercase names, 25/132 no signature, ZATCA to 10/19
non-Saudi, Ministry of Endowments as proof x7, vague subjects. Deliverability unknown: getdnaerp.com registered 2026-11-02,
30/44 recipients on M365 / gateways, no seeds, bounce 3/44.
- [ ] USER: top up No2Bounce · decide: rebuild segments (SME/mid factories KSA, size = prefer, drop funding signals + 500+ +
      copy) · allow info@ for < 50 staff · research cap 60 -> 150-200 · writer fixes · placement seeds / 2nd domain
# Gemini over quota + stuck pipeline (2026-11-21) — live campaign "Factories/Manufacturing", started 11:54Z
Live login in backend/.env (not committed; USER to rotate the password). Read-only check found: Gemini 0 OK / 24 failed today, every call
429 "exceeded your current quota" -> each research call waited on 2 Gemini tries + 8 s, then Groq; discovery + research
used the 50 s pass, the contact step never ran (0 contacts every pass, Anymail 0 lookups); free search let directories in
(tradeling, abraa, souqbulk, emis …); banner said "No Gemini key" with a key saved.
- [x] llm.ts: per-key Gemini MODEL PAUSE (setting `ai_gemini_paused`, per model): 429 per-day / "limit: 0" / 401-403-404
      -> 60 min; per-minute -> Google's RetryInfo (15 s-5 min); unknown -> 2,4,8…60 min by strikes. Paused models are
      skipped (no request); no 8 s retry on a Gemini quota error; success or a passing Test clears it. Not applied to
      search calls (free key = "limit: 0" on SEARCH quota only; search block covers it). aiStatus: providers.gemini.paused,
      canSearch false while the main model is paused.
- [x] service.ts runPass order: contact -> verify -> score -> write -> research -> discovery -> queue ("finish before you
      start"); no searches while >= 12 found wait; no search with < 8 s left.
- [x] Directories: CONTENT_BLOCK += tradeling go4worldbusiness merkandi emis kuwaitlocal dubailocal placedigger abraa
      revenuebase kurationai reachuae wholesalersnetwork souqbulk tradedubai (titles checked; b2bfoods/bismi/quickbasket
      are REAL companies, not blocked). discover.notACompanyReason() shared; research asks the AI `siteType`
      (+ siteTypeFromText fallback); service.notCompanySite() skips before research / after research / before contact.
      prospects.site_ok = 1 on "Put back" -> never skipped for its site again.
- [x] Banner: no key / "Gemini isn't answering: <reason>" / "Gemini web search is off"; readiness.geminiKey + geminiPaused.
      Agent tab: "Gemini isn't answering · Groq does the research and writing meanwhile" box with Google's error + until.
- [x] `.same-test/quota-test.ts` 41/41; cp 47 · sq 39 · db 58 · ld 45 · tg 72 · tg-results 48 · n2b 34 · ai-search 21 ·
      finder 37 · engine 121 = 563/563; both tsc; vite build.
- [x] PUSHED 11b0c6f (fast-forward from d80520c, 11 files). Railway email 12:47:13Z, easygoing-kindness 12:47:14Z;
      live bundle index-D12t0JTP.js has the Agent notice; /integrations returns providers.gemini.paused.
- [x] Follow-up: verify step also skips directories already at contact_found (the old code had an Anymail "CEO" at
      go4worldbusiness.com there). quota-test 42/42; all suites 564/564.
- [ ] USER: Google AI Studio -> the key's project -> usage + billing; then Agent -> Gemini -> Test (lifts the pause).
# Alerts on phone + computer (Web Push, 2026-11-26)
USER chose: replies handed to you · interested · drafts waiting for approval. Nothing else alerts.
- [x] backend `v2/push/`: webpush.ts (VAPID ES256 JWT + RFC 8291 aes128gcm with WebCrypto, no library), service.ts
      (push_subscriptions, push_log UNIQUE(message_id, kind), VAPID keys encrypted in settings `push_vapid` via
      engine/crypto — unreadable keys -> new keys + devices dropped, app re-subscribes on load; prefs `push_prefs`;
      alertForMessage: interested > handoff (needs_human/failed) > draft, < 24 h old only, one per reply+kind, claim
      serialized, > 5 sent in 10 min -> held, flushHeld (worker, 60 s) sends ONE grouped alert, handled ones dropped;
      404/410 -> device removed, 403 x3 -> removed), module.ts (GET /api/v2/push, subscribe, unsubscribe,
      DELETE devices/:id, PUT prefs, POST test). Subject: env PUSH_SUBJECT || mailto:outreach@dna.systems.
- [x] inbox/service.ts: alertFor() after processPending + sendDue (worker work only, never human clicks), fire and
      forget; settleAlerts() for tests.
- [x] frontend: public/manifest.json + icon-192/512/maskable-512 (light square) + badge-96 (white silhouette);
      public/sw.js = push-only worker (no cache, no fetch handler; still clears the old PWA's caches);
      lib/v2/push.ts; screens/Alerts.tsx (bell in the brand bar, dialog PORTALLED — the bar's backdrop-filter traps
      fixed children); App.tsx /?thread= + /?tab= deep links, SW "dna-open" message, icon badge, resyncPush;
      Inbox listens to "dna-open-thread".
- [x] push-test 49/49 (payload decrypted with http_ece, VAPID verified, real Inbox flow, burst, gone devices);
      all suites 620/620; REAL round trip through Mozilla's push service (WebSocket client) delivered + decrypted;
      headless Chromium: worker registered, manifest found, Off -> On, iPhone steps, both themes, 390 px, 0 errors.
- [x] PUSHED f18fb68 (fast-forward from b713490, 18 files; staged tree built + booted in /tmp/stage, byte-identical).
      Railway easygoing-kindness 11:19:05Z, email 11:19:08Z. Live: sw.js / manifest.json / icons 200, bundle
      index-MRy6tRyO.js has the dialog, GET /api/v2/push (signed in) returns production's own VAPID key; a real
      round trip production -> Mozilla push -> decrypted OK (test device removed again).
- [ ] USER: delete the OLD Outreach icon from the iPhone Home Screen first (iOS keeps the manifest from install time).
- [ ] USER: on iPhone open the app in Safari -> Share -> Add to Home Screen -> open Outreach, sign in -> bell -> Turn on.
      (iOS 16.4+; the Home Screen app has its own sign-in.) Desktop/Android: bell -> Turn on, then Send a test.
# Megaphone logo (2026-11-26) — PUSHED b713490, live
Source: uploads/DNA_ERP_Main_Icons_(OR).webp (1000x870, transparent). Made with sharp in a scratch dir:
public/mark-megaphone.png (256, transparent; header + sign-in disc), favicon-megaphone-32/64.png (on #f2f3f5 disc),
apple-touch-icon.png (180, light square). Old dna-mark.png + favicon-32.png removed. Wordmark (CDN) unchanged.
# FOLLOW-UP 1 SENT MINUTES AFTER EMAIL 1 (found + fixed 2026-11-26)
Instantly's step `delay` = wait AFTER that step, before the NEXT (spec: "the delay value before sending the NEXT
email"); instantlySteps() sent delay 0 on step 1 and each follow-up's own delayDays on itself -> follow-up 1 went out
minutes after the first email. Live 09:08Z: 5 first emails + 4 follow-up-1 = 9 sends. Campaign PAUSED 09:10Z (app +
Instantly status 2) by me.
- [x] sender.ts instantlySteps: step i carries step i+1's delayDays (min 1), last step 0, delay_unit days.
- [x] repairInstantlyDelays(): re-sends the sequence once per old Instantly campaign (stats_json.stepDelaysFixed marker,
      event "Fixed the follow-up timing…"); runs 10 s after the worker starts and inside setInstantlyRunning(true)
      BEFORE activate — if it fails, activate is refused (stays paused). New campaigns are marked at creation.
- [x] sq-test 46/46 (updated 2 old expectations that encoded the wrong mapping + 6 new checks); all suites 571/571.
- [ ] USER: resume the campaign once the deploy is verified (Campaigns -> Factories/Manufacturing -> Start).
# Both mailboxes on Instantly (2026-11-26, USER chose "option 1")
b.alshayeb@getdnaerp.com had been connected with "Sign in with Google" on 5 Nov -> own-engine mailbox, judged on inbox
tests (no test inbox -> "warming" forever, warmup_mode off so no warmup graph) although Instantly warmed it (21 d, 100%).
- [x] DELETE /api/v2/mailboxes/<its id> (removeOwnMailbox; nothing was queued) + POST /mailboxes/sync (forceDns) ->
      re-added as an Instantly mailbox, all 5 checks pass, ramping at 5/day. m.magdy@ ramping at 19/day.
- [x] Campaign "Factories/Manufacturing" engine -> instantly: next pass created Instantly campaign
      "Factories/Manufacturing · DNA" (2 mailboxes) and queued 17 of 18 approved (pic.com.kw = catch-all, waits under
      the 15% daily catch-all share). The Google sign-in APP (connection) is still saved; no own mailboxes left.
- [ ] USER: No2Bounce is OUT OF CREDITS (00:46Z "You don't have enough credit") -> guessed addresses can't be checked.
- Possible later: show Instantly warmup on own mailboxes (warmup_mode stays "off" even when Instantly warms it).
# DEPLOYMENT (verified 2026-11-01) — a push to main deploys EVERYTHING; there is NO manual publish
Railway project `magnificent-rejoicing`, both services auto-deploy from `MohamedMagdy90/email` main on every push:
- `email` = backend -> https://email-production-3c14.up.railway.app
- `easygoing-kindness` = FRONTEND -> https://easygoing-kindness-production-94d8.up.railway.app (builds frontend/, its
  bundle calls the backend URL directly; it served the 9b screens minutes after the 79e2479 push).
TWO HOSTS => the browser never reaches /api on the frontend host (it serves index.html there). So:
- Mailbox sign-in (FIXED 2026-11-01): redirect URI = the BACKEND's `/api/v2/oauth/callback` (`apiOrigin()` from
  VITE_API_URL); full-page round trip (`returnTo`) -> backend callback -> 302 to the app `#dnaOauth=<json>` ->
  `captureReturnedOAuth()` stores it, Mailboxes/Agent announce it. Same host (dev) keeps the popup.
- Unsubscribe base: APP_URL / the address a callback came in on (`engine_callback_base`) / RAILWAY_PUBLIC_DOMAIN,
  each checked with GET /api/health (JSON = us). The old `engine_public_base` (written at sign-in START) is ignored.
Check a push: `gh api repos/MohamedMagdy90/email/commits/<sha>/statuses` (one status per service) and grep the
live `assets/index-*.js` for a new string. Netlify is NOT part of the live setup (no Netlify status on any commit);
every older "USER: republish Netlify" item below was wrong and is void. Keep leaving the 4 Same-preview frontend
files out of commits: the frontend service builds from the repo.

# Anymail Finder = paid last resort for addresses (2026-11-05)
API v5.1 (docs read 2026-11-05): POST /find-email/person {domain, full_name, linkedin_url?} 1 credit only when VALID;
POST /find-email/decision-maker {domain, decision_maker_category[]} 2 credits only when valid (ceo/finance/operations/it/
buyer/logistics/sales/marketing/engineering/hr); GET /account free (credits_left). Header `Authorization: <key>`.
Not found / blacklisted free; repeats within 30 days free; since 5 Oct 2026 risky -> not_found (only valid returned).
- [x] `backend/src/v2/finder.ts`: key (setting anymail_api_key / env ANYMAIL_API_KEY), monthly credit cap
      (anymail_monthly_cap, default 400 = $29 plan), tables finder_usage (month, kind) + finder_cache (found 90 d,
      miss 30 d), 402 -> 1 h pause (cleared by a passing key test), 90 s timeout, categoriesForTitles (campaign order,
      max 3, CEO always kept as fallback), testAnymail.
- [x] contact.ts order: site people -> Gemini search -> Anymail decision maker (title filter applies) ; address:
      published -> pattern (+No2Bounce) -> if not published/valid: Anymail person -> else keep our guess. Finder
      unavailable (cap/credits/key) = HOLD, never skip. email_source "finder"; verify.ts rememberFinderVerified caches it
      as valid (source anymail) so No2Bounce is never spent on it.
- [x] service.ts: finderOn per pass, stops asking for the pass after "unavailable", notes credits used.
- [x] Agent -> Connections "Email finder · Anymail Finder" card (key test-before-save, credits this month / cap meter,
      cap field); LeadDrawer "found by Anymail Finder".
- [x] `.same-test/finder-test.ts` 37/37 (fake API); all suites 522/522; both tsc; vite build.
- [x] PUSHED d80520c (fast-forward from 6571a99, 12 files; staged tree built + booted in /tmp/stage, byte-identical).
      Railway: email success 10:20:56Z, easygoing-kindness 10:21:09Z; health 200; live bundle index-DwA6OUNv.js has the card.
- [ ] USER: save the Anymail Finder API key in Agent -> Connections (Test & connect), set the monthly cap.
- Stuck leads (held "no people named", or skipped "no working address") are retried automatically only for holds
  (24 h). Skipped ones: Leads -> select -> "Research again" sends them back through the contact step.

# Research ran "without AI" with a Gemini key saved (2026-11-04)
ROOT CAUSE: discovery runs first and asks Gemini to search (Google Search grounding). Grounding is "Not available" on
the FREE tier for every Gemini 3+ model (pricing page; paid = 5,000 searches/mo free then $14/1k). The refused search
threw LlmUnavailable -> discover set `aiStopped` -> runPass set aiOk=false for the WHOLE pass -> research fell back to
"Read N page(s) of X without AI", no scoring/writing; discovery also `break`-ed without trying the free search.
The key test only sends a plain prompt to Flash-Lite, so it passed.
- [x] llm.ts: per-key `ai_search_block` setting (kind key=12h / busy=15m, Google's error, reason); a blocked search
      throws at once (no network); success / passing key test clears it; aiStatus().canSearch false while blocked +
      `search.blocked`; testProvider("gemini") checks search separately (`search: {ok, model, error}`, 1 search request);
      no 8 s retry on 429 "limit: 0".
- [x] discover.ts: refused search -> same step via the free web search, `searchUnavailable` (AI stays on); only the
      daily budget sets `aiStopped`. contact.ts: refused person search -> `searchFailed`, hold (not skip).
- [x] service.ts: pass-local `canSearch`; stopAi note + research event say WHY AI was skipped.
- [x] Agent tab: "Web search is off · research and writing still use Gemini" notice with Google's answer + billing hint;
      Test result shows "web search works" / "the key works, but web search is off".
- [x] `.same-test/ai-search-test.ts` 21/21 (fake Gemini refusing grounding like a free key; failed 12 checks before
      the fix); cp 47 · sq 39 · db 58 · ld 45 · tg 72 · tg-results 48 · n2b 34 · engine 121; both tsc; vite build.
- [x] PUSHED 6571a99 (fast-forward from d75f7ba, 8 files; staged tree built + booted in /tmp/stage first). Railway:
      easygoing-kindness success 14:02:12Z, email success 14:02:54Z; health 200; live bundle index-BjxcfQsn.js has the notice.
- [ ] USER: to let Gemini find companies + decision makers, turn billing on for the key's AI Studio project, then
      press Test on the Gemini key (clears the block). Without billing: free web search + AI research/writing.

# Own sending engine (STARTED 2026-10-24) — plan in `.same/own-engine-plan.md`
Decisions: all accepted — both Google + Microsoft, warmup test with Instantly, ramp 5 -> +2 -> 30.
Env 2026-10-24: snapshot restore again -> DB parked in `.same/corrupt-db-backup-20/`, .git re-cloned, deps reinstalled.
Code lives in `backend/src/v2/engine/` (+ `v2/schedule.ts`). Built against documented Gmail API / Graph
behaviour and fake servers; the Phase 0 items below need REAL accounts to confirm.
- [ ] USER: buy 2 domains, 2 Workspace + 2 Microsoft 365 mailboxes, seeds; create the OAuth apps
- [ ] 0 Spike: Google + Microsoft OAuth send/read, MIME List-Unsubscribe, threading, Arabic, Railway Hobby
### Backend (all phases built; verified 2026-10-25)
- [x] 1 Connections + mailboxes (OAuth, encrypted tokens, provider layer, DNS assistant)
- [x] 2 Inbox tests (seeds, placement_tests, grid)
- [x] 3 Gate / ramp / auto-pause on inbox tests; warmup optional; Instantly warmup-only
- [x] 4 Send queue (outbox, windows, gaps, threading, stop on reply, unsubscribe, engine switch)
- [x] 5 Reply + bounce reader -> existing Inbox
- [x] 6 Stats from own data (campaign stats + campaign_daily via bridge.syncOwnCampaign)
- [x] 7 Warmup on/off comparison (experiment.ts, 21 days, 10-point rule)
- [x] engine-test.ts 106/106 (was crashing at check 15). Fixed 2025-10-25:
      test bugs: crypto check ran before boot; duplicate placement rows; clock rewound with gaps set;
      fake mail stamped with the wall clock; two over-broad assertions.
      REAL bug A: `queueApprovedOwn` / `syncOwnDaily` used the wall clock, the queue its own clock ->
      bridge now uses `queueNowIso()` (exported from queue.ts) everywhere.
      REAL bug B: `createCampaign` defaulted to engine "own" whenever Instantly wasn't connected, even
      with ZERO own mailboxes -> cp-test 36/47, sq-test 30/39. Now "own" only once own mailboxes exist.
- [x] All suites: cp 47 · sq 39 · engine 106 · db 48 · ld 45 · tg 72 · n2b 34 = 391/391; both tsc clean
### Frontend (built; verified 2026-10-27)
- [x] F1 `lib/v2/engine.ts` typed client + mailboxes types (engine, placement, provider, checks)
- [x] F2 Agent -> Connections: Mail accounts (Google / Microsoft app setup + status), Test inboxes,
      Instantly card becomes "Warmup (optional)", APP_SECRET warning (`screens/engine/Connections.tsx`)
- [x] F3 Mailboxes: Add mailbox (sign in), own-mailbox detail, DNS assistant per domain, inbox-test
      grid, warmup experiment panel (`screens/engine/{AddMailbox,DnsSetup,InboxTests,shared}.tsx`)
- [x] F4 Campaigns: engine switch per campaign, "Sending today" tab (`screens/engine/SendingToday.tsx`)
- [x] F5 both tsc clean (TS 5.9.3), vite build OK, suites engine 109 · cp 47 · sq 39 · db 48 · ld 45 ·
      tg 72 · n2b 34 = 394/394; live HTTP smoke: every /api/v2/engine GET 200 logged in, 401 without,
      also via the vite proxy. Screens reviewed from `.same/shots-tmp/` (preview tool can't log in).
- [x] PUSHED a0a921e to main (fast-forward from 150fd16). Railway deployment 7354271427 success
      2026-10-27T08:59:37Z (~1m40s). Verified live: health 200, public /api/v2/oauth/callback serves
      the engine's page (old build had no such route). Staged tree was built + booted in isolation
      first (/tmp/stage: both tsc, vite build, 8 modules mounted). Left out on purpose:
      frontend/{package.json,bun.lock,tsconfig.json,vite.config.ts} (Same preview edits),
      frontend/dev-dist/, frontend/output/, .same/shots-tmp/.
      NOTE: unknown /api/* routes answer 401 (auth runs first), so a 401 does NOT prove a route exists.
- [x] Two-host sign-in + unsubscribe base fix (2026-11-01): engine-test 121/121 (+12: two hosts, unsubscribe base);
      real browser on the live layout (app :4173 built with VITE_API_URL, API :3997, Google consent faked): shows the
      backend redirect URI, returns to the app, toast "…is connected.", mailbox saved, no page errors.
      PUSHED d75f7ba (fast-forward from 79e2479, 4 files). Both Railway services success ~30s after the push
      (email 11:56:55Z, easygoing-kindness 11:56:59Z); live bundle index-DAxiJ1NV.js has dnaOauth + returnTo.
- [ ] USER: in the Google / Microsoft sign-in apps register https://email-production-3c14.up.railway.app/api/v2/oauth/callback
- [ ] USER: set APP_SECRET on Railway BEFORE connecting real mailboxes (else tokens are encrypted
      with a key kept in the same database).
- [x] (void) Netlify republish: the frontend deploys on push (Railway service easygoing-kindness)
- Env 2026-10-27: snapshot restore again -> DB parked in `.same/corrupt-db-backup-23/`, deps reinstalled,
  ONE dev server (`nohup bun run dev > /tmp/dev.log 2>&1 &`).
  GIT REMOTE IS `MohamedMagdy90/email` (NOT `bandoorahamra/dna-outreach`, which is a stale Aug copy).
  Restore: `gh repo clone MohamedMagdy90/email /tmp/email-git -- --no-checkout` -> move .git -> `git reset -q`.
  Backend has no local tsc: run `../frontend/node_modules/.bin/tsc --noEmit -p .` from backend/.

# Outreach v2 (2026-10-20) — full plan in `.same/outreach-v2-plan.md`

## Phase 0 — DNA console UI port (DONE)
- [x] Design system from dna-erp-api `partner_console.PAGE` + `leads_console.CSS` (dark default,
      light on `html[data-theme=light]`, shared `dnaConsoleTheme` key, set before first paint)
- [x] Tailwind tokens (ink/cream/paper/line/muted...) remapped to DNA vars + new semantic tokens
      (brand/onbrand/sunk/hov/okb/wnb/dgb/inb/pub/tlb/keep1...)
- [x] Codemod: every hard-coded hex + ink fills in all screens -> semantic tokens
- [x] Shell: sticky brand bar (DNA lockup, divider, mark on light disc, "Outreach console"),
      who-block (theme toggle, avatar, account, sign out), title row slot, underline tabs
- [x] `PageHeader` portals each screen's title/subtitle/actions into the shell title row
- [x] DNA gate for Login + Setup; DNA toast; DNA modal; quiet `.stab.on` style for filters
- [x] Local env: corrupt SQLite parked in `.same/corrupt-db-backup-10/`, deps reinstalled, ONE dev server
- [ ] USER: eyeball both themes in the preview (screenshot tool could not capture this preview)

## Decisions (2026-10-20)
Instantly engine · 6 mailboxes, 2 vendors (Zapmail + Mailforge) · Gemini key later · Reacher self-hosted ·
Explee WORKFLOW only · auto-reply FULLY automatic + tone controls.

## v2 foundation (DONE — integrator)
- [x] `.same/ref/instantly-api-notes.md` from the official OpenAPI spec (+ tz enum: no Asia/Riyadh -> Asia/Baghdad)
- [x] `v2/schema.ts` (11 tables) · `v2/events.ts` · `v2/llm.ts` (Gemini+search / Groq / OpenRouter, pacing,
      budget, mock) · `v2/instantly.ts` · `v2/verify.ts` (built-in + Reacher, name-pattern finder) ·
      `v2/agent-settings.ts` (tone/auto-reply/policy/KB) · `v2/core-routes.ts` · `v2/index.ts` loader
- [x] backend tsconfig `types: ["bun"]` + `@types/bun` (TS 6 no longer auto-includes @types)
- [x] Frontend: `req` exported, `lib/v2/core.ts`, stub screens, tabs (agent group | classic), inbox badge
- [x] `.same/v2-contracts.md` — binding contract for the workstreams
- GOTCHA: the platform supervisor logs to /tmp/dev.log — never delete it, never start a 2nd `bun run dev`

## v2 workstreams (parallel task agents)
- [x] A Mailboxes — sync, health snapshots, readiness gate, ramp, auto-pause, UI (2026-10-20, NOT pushed yet)
      backend/src/v2/mailboxes/: policy.ts (pure gate/ramp/pause), view.ts (pure view), service.ts
      (sync + evaluate + push to Instantly + manual actions + getSendableMailboxes/syncMailboxes),
      example.ts (preview pool run through the real policy), module.ts (routes + 30-min worker).
      Adds columns mailboxes.target_custom, mailboxes.missing_since. Policy in settings `mailbox_policy`,
      last sync in `mailbox_last_sync`.
      Gate: connected · warmup on · MX/SPF/DKIM/DMARC · 14 days (7 pre-warmed) · 95% inbox (>=20 emails/7d).
      Ramp 10 → +3/day → 30, auto-start unless held. Pause: Instantly error/paused, warmup banned,
      DNS fail, inbox < 90%, bounces > 3% after >= 50 sends counted SINCE THE CURRENT RAMP STARTED
      (so a resumed mailbox gets a clean slate). Pause is sticky; Resume re-gates and restarts the ramp.
      Keep-warmup-on re-enables warmup each sync. Removed-from-Instantly mailboxes pause + "missing".
      Verified: 33/33 simulation checks against a fake Instantly on SQLite AND PGlite (Postgres 18);
      HTTP routes; both tsc clean; screenshots desktop/mobile/light via headless Chromium.
      GOTCHA: `touch backend/src/index.ts` does NOT trigger bun --watch — restart the ONE dev server.
      GOTCHA: 3 dev supervisors were running at once (DB corruption cause); pkill doesn't stop them, kill -9 does.
- [x] B Inbox (2026-10-21, built directly, pushed to main)
  - Backend `backend/src/v2/inbox/`: classify.ts (latestReply quote-stripper incl. Arabic Gmail headers,
    STRONG rules first: bounce / legal / short unsubscribe / auto-reply OOO + return date — never wait on a
    key; then AI (fast tier, JSON); weak rules only without AI; else needs_human conf 0), writer.ts (reply
    prompt = voicePrompt + KB + per-category guide + history + research; checkReply guardrails: placeholders,
    foreign links, "as an AI", discount not in KB, too long -> held as draft), service.ts (sync received +
    manual sends every 3 min, per-thread history backfill via `threads.backfilled_at`, process -> decideReply()
    -> silent | handoff(+draft) | draft | schedule; send due replies from the SAME eaccount in-thread;
    supersede / already-answered / paused / settings-changed re-checks before sending; 72h stale -> draft;
    retry 429/5xx x3; outcomes -> prospects + Instantly interest + block list; manual actions; views),
    example.ts (8 fictional Gulf threads run through the live rules), module.ts (routes + 20s worker).
  - Adds columns: messages.send_attempts / ai_source / ai_meta, threads.instantly_campaign_id / backfilled_at.
  - `/counts.unread` excludes needs_human threads, so the shell badge (unread + needsHuman) counts once.
  - Frontend: `lib/v2/inbox.ts`, `screens/Inbox.tsx` (setup + live rules board, example mode, 3-pane inbox,
    agent card with confidence / correct-category / approve / edit / rewrite chips / send now / don't send,
    composer, lead panel, "Test a reply" playground), `index.css` ib-* classes (height measured in JS).
  - Verified: 76/76 e2e checks (fake Instantly + mock LLM, own SQLite), HTTP smoke on the dev server,
    both tsc, vite build, screenshots dark/light/Arabic/390px.
  - Env after every snapshot restore: data.sqlite corrupt + node_modules empty + .git empty -> park DB in
    `.same/corrupt-db-backup-N/`, re-clone .git, `bun install` x3, ONE `bun run dev`.
- [ ] C Campaigns — AI lead engine (STARTED 2026-10-21). Spec: `.same/campaigns-spec.md` (BINDING).
      API types + client: `frontend/src/lib/v2/campaigns.ts` (written first; backend views must match it).
  - [x] C0 Spec + typed client (integrator)
  - [x] C1 Backend `backend/src/v2/campaigns/` (built directly, no task agents — user's request)
        Files: types, schema, suppression, web, offer, icp, discover, research, contact, qualify (verify +
        score), writer, sender, service (views/CRUD/actions/runPass/worker), module (routes).
        Tests: `.same-test/cp-test.ts` 47/47 on SQLite (fake web + fake Instantly + mock LLM, real routes).
        Postgres (PGlite socket) crashed the container (exit 137) -> not run; SQL reviewed by hand.
        Run: `cd backend && SQLITE_PATH=/tmp/cp-test.sqlite V2_WORKERS=0 DISABLE_READER=1 bun ../.same-test/cp-test.ts`
        Held, not skipped: no-person-without-Gemini (24h) and unverifiable guess without Reacher (12h).
        GOTCHA: container restarts wipe /tmp, node_modules, .git and REVERT terminal (sed/python) edits made
        since the last snapshot. Use the file tools for edits.
    - [x] types.ts + idempotent columns (prospects.written_at / approved_at / stage_changed_at, ...)
    - [x] suppression.ts — NEVER contact: old `contacts.status IN ('unsubscribed','bounced')`, prospects
          unsubscribed/bounced/complaint/legal in ANY campaign, anyone contacted by another campaign in the
          last 90 days, excluded domains, our own domains (dna.systems, agent website, mailbox domains)
    - [x] offer.ts — learn the offer from the website (reader fetch + AI), fallback = agent knowledge base
    - [x] icp.ts — propose segments (industry x country x size, titles, search queries, fit + why);
          no-AI fallback = sensible defaults per kind (customer / partner)
    - [x] discover.ts — Gemini search grounding, else free web search (searchRaw); dedupe by registrable
          domain; drop directories / social / junk / excluded; segment cursor + exhausted
    - [x] research.ts — home/about/team/contact pages -> AI JSON (description, industry, size, city,
          people + titles, hooks, emails on site); reuse research < 90 days; heuristic fallback without AI
    - [x] contact.ts — decision maker by title priority; LinkedIn URL via search only (never scrape
          LinkedIn); findEmail() patterns; role address only if policy allows
    - [x] verify step — verifyEmail(); policy: valid ok, catch-all within share cap, unknown only if
          allowUnverifiedGuesses, risky/invalid skipped
    - [x] score.ts — AI fit score 0-100 vs segment + offer; below minFitScore -> skipped (parked)
    - [x] writer.ts — first email + up to 2 follow-ups (observation / outcome / question, no links in
          email 1, voicePrompt, EN/AR); guardrails (placeholders, links, "as an AI", invented numbers, length)
    - [x] review — reviewFirst (default on): written emails wait for approval; approve / edit / rewrite / skip
    - [x] sender.ts — one Instantly campaign per campaign, copy in custom variables (subject_1, body_1..3),
          text-only, no open/link tracking, stop on reply, unsubscribe header, schedule by country
          (Asia/Baghdad, Sun-Thu in the Gulf), email_list = getSendableMailboxes(); push within capacity;
          hold approved leads while no mailbox is sending; sync lead status -> sent
    - [x] service.ts worker (60s tick, per-step budgets, daily caps, backoff, events) + module.ts routes
    - [x] Tests: fake Instantly + mock LLM + fake web, own SQLite; SQLite AND Postgres (PGlite)
  - [x] C2 Frontend (built directly): `screens/Campaigns.tsx` (list + routing) + `screens/campaigns/`
        {parts, forms, Wizard, Leads (review / table / lead panel), CampaignView (funnel, blockers, tabs)}.
        tsc + vite build clean. Live smoke on the dev server (no AI): real dna.systems read (5 pages),
        fallback offer + default segments, free search found real companies; listicles / lead databases /
        setup agencies / government now dropped at discovery (search.ts blocklists + isContentTitle).
  - (spec) list was: list, new-campaign wizard (offer -> ideal
        customers -> rules -> launch checklist), campaign view (funnel, leads table + lead panel, review
        queue, segments, offer, settings, activity), not-connected states, dark/light, 390px
  - [x] C3 Integrate: both tsc, vite build, 47/47 test, live smoke on the dev server, version
        (screenshot tool can't log in — USER to eyeball the Campaigns tab)
  - [x] C4 Backend LIVE (2026-10-23): pushed f2b0706 (phases 5-9 on top of 075c581) to main; Railway
        deployed it in ~2.5 min (deployment success 23:38:04Z), /api/open now 401 = new backend.
        (075c581 itself never deployed; a stray deployment of 848e4f7 appeared 4s later and went inactive.)
        Verified first: both tsc, vite build, SQLite suites 251/251, Postgres (PGlite) smoke 44/44
        (`.same-test/pg-smoke.ts`, needs an API on :3999 with DATABASE_URL -> PGlite).
        Backup branch: backup/workspace-tabs (same commit, safe to delete).
        NOT committed on purpose: frontend/{package.json,bun.lock,tsconfig.json,vite.config.ts} — the Same
        preview injected same-runtime / react-grab into them. Never commit those edits.
  - [x] (void) Netlify republish: the frontend deploys on push (Railway service easygoing-kindness).
        dist/_redirects proxies /api/* to Railway. Until then the live frontend talks to the new API.
- [x] D Agent tab (2026-10-21, built directly, NOT pushed)
  - Backend (additive): `agent-settings.ts` gains `REPLY_CATEGORIES` (12: 7 reply, 2 locked human, 3 silent),
    `decideReply(settings, {category, confidence, autoRepliesInThread})` -> send|draft|handoff|silent + reason
    + delay (THE function the Inbox workstream must call), `resolveAgentSettings(patch)` (preview, never writes);
    sanitize now filters hand-off ids to known + always adds locked, coerces booleans, caps string lengths;
    getAgentSettings clones the defaults (sanitize used to mutate DEFAULT_AGENT_SETTINGS in place).
    `agent-preview.ts`: fixed fictional prospect + inbound question, `buildSamplePrompt`, `readSample`.
    `testProvider(p, key?)`, `testReacher(override?)`; `/integrations/test` accepts key/url/secret (test
    BEFORE save); `/integrations` adds `instantly.mailboxes {total, sending}`.
    Routes: `GET /api/v2/agent/meta`, `POST /api/v2/agent/rules/preview`, `POST /api/v2/agent/voice/preview`.
  - Frontend: `lib/v2/agent.ts`; `screens/Agent.tsx` = 3 tile-tabs (Connections / Voice & tone / Auto-reply)
    · one draft + sticky save bar (Cmd/Ctrl+S, beforeunload) · live prompt with changed-line flash · sample
    writer (needs AI key) · rule board + scenario tester against the UNSAVED draft.
  - GLOBAL FIX: `index.css` `* { border-color }` moved into `@layer base`. Unlayered, it beat every Tailwind
    border utility app-wide (border-accent/brand/keepl/wnl, focus:border-accent all rendered grey).
  - Verified: 55/55 logic checks (mock LLM, own SQLite), 13/13 HTTP checks (fake Reacher), both tsc,
    screenshots dark + light + 390px via headless Chromium (libs unpacked to /tmp, no root).
  - Env (twice this session): snapshot restore corrupts data.sqlite + empties node_modules ->
    `.same/corrupt-db-backup-11/`, `-12/`; reinstall; ONE `bun run dev` (log /tmp/dev.log).
  - (Resolved by B: `/api/v2/inbox/counts` now exists.)
- [ ] Integrate: static imports, typecheck, end-to-end mock run, design review, version

## v2 workspace tabs (planned 2026-10-21) — spec in `.same/outreach-v2-plan.md` §8, decisions 8-13 in §7
Prerequisite: Railway serving the current backend (`/api/open` still 200 on 2026-10-21), then Netlify.
- [x] Phase 5 Targeting setup — market per campaign (countries, cities, size, excluded industries, must/must-not,
      language, ranked titles, never-titles, role addresses, min fit), structured segment builder, `taxonomy.ts`
      + `CITIES`, generated EN/AR searches, TARGET-CHECK step (today country/industry/size are never checked),
      `skip_rule`, re-check dry run, sample preview, global `exclusions`, migration of existing segments
      (2026-10-23: wizard wiring finished — Market + Segments steps; tg-test 72/72, cp-test 47/47, both tsc)
- Env 2026-10-23: snapshot restore again -> DB parked in `.same/corrupt-db-backup-18/`, .git re-cloned
  (`gh repo clone --no-checkout` + `git reset`), 3x bun install, ONE dev server (`nohup bun run dev > /tmp/dev.log`).
  The platform supervisor survives `kill`; `kill -9` the pids of `bun run dev` + concurrently.

### Build order for 6-9 (2026-10-23)
- [x] 6a backend `v2/leads/` (list people/companies + facets, detail + thread, bulk via campaign service,
      stage override -> Instantly interest, saved views, CSV import job + export, counts) + `ld-test.ts` 45/45
      New campaign-service writes: reresearch / reverify / move / setStageByHand / notes / skipForExclusion.
      Columns: prospects.lead_source, notes, sequence_id/version, variant, last_step(_at), replied_step;
      campaigns.sequence_id; segments.suggested_* / status_reason. Imported people keep their person through
      research (`email_source = 'import'`). `suppressionReason(email, cid, pid?, companyId?)` for imports.
- [x] 6b `lib/v2/leads.ts` + shared campaign filter (`screens/shared/CampaignFilter.tsx`, key `dnaCampaignFilter`)
      + `screens/Leads.tsx` (People/Companies/Pipeline, built-in + saved views, facet filters, skipped breakdown,
      column picker, bulk bar, import dialog, export) + `leads/{LeadDrawer,CompanyDrawer,Pipeline,ImportDialog}`.
      Campaign view uses LeadDrawer (old LeadPanel removed). `openCampaign` / `openThread` helpers.
- Env 2026-10-23 (2nd restore mid-session): node_modules + .git + /tmp wiped again, DB -> corrupt-db-backup-19.
  Use `./node_modules/.bin/tsc` in frontend (bunx pulls TS 6, which rejects `baseUrl`).
- [x] 7a backend `v2/sequences/` {model, store, service, module} (sequences + sequence_versions, 5 starters,
      migration from followUps, writer/sender refactor, preview on real lead or sample, rewrite-unsent, step stats,
      lead progress from Instantly) + `sq-test.ts` 39/39. Instantly `step` / `email_replied_step` = ZERO-based.
      Guard: a longer sequence is refused while leads are mid-sequence in Instantly (they'd get an empty email);
      copy written for a shorter version is sent back to the writer at push. Template-only sequences need no AI.
      `instantly.ts`: campaignDailyAnalytics + campaignStepAnalytics. Manual copy edit keeps unsent steps.
- [x] 7b `lib/v2/sequences.ts` + `screens/Sequences.tsx` (overview | editor) + `sequences/Editor.tsx` (timeline,
      angles, AI/template, variable chips, delays, thread + booking-link rules, preview panel, library, stats,
      versions, save bar). Campaign view "Sequence" tab; wizard Sequence step (7 steps); follow-up fields removed
      from Rules. `Textarea` now forwards refs.
- [x] 8a backend `v2/dashboard/` (`campaign_daily` sync, aggregate, pause-all / resume-all) + `db-test.ts` 48/48
- [x] 8b `screens/Dashboard.tsx` (needs-you, KPI tiles + sparklines, funnel, trend, tables, capacity, activity)
  - [x] backend: dashboard engine-aware (capacity = readiness("all") + mailboxes listView summary;
        approved split by engine; firstSendNote scoped to the engines of the campaigns in view; campaign
        engine + per-engine queue limit; nextReady per engine; pause counts are global, not filtered)
  - [x] `lib/v2/dashboard.ts` + `screens/Dashboard.tsx` + `db-*` CSS (index.css end)
  - [x] Shell: Dashboard first, new visit lands on it (tab in sessionStorage); Leads preset view
        (`openLeads()` in campaigns/parts.tsx -> localStorage `dnaLeadsPreset`, peeked + cleared in Leads)
  - [x] db-test 58/58 (+10 engine-aware checks); all suites 404/404; both tsc; vite build; live HTTP smoke
  - [ ] NOT DONE: screenshots of the populated dashboard. Chromium + /tmp/shot are wiped by every
        container restart; a demo-seed script hung twice in the file tool. USER to eyeball it in the preview.
  - [x] PUSHED b1e8432 to main (fast-forward from a0a921e). Railway deployment 7470269415 success
        2026-11-01T07:53:53Z (~32s). Staged tree built + booted in isolation first (/tmp/stage: both tsc,
        vite build, 8 modules, dashboard 200 / 401). Production health 200 afterwards.
  - [x] Dashboard tab is live (frontend service deploys on push; verified in the 79e2479 bundle)
- Env 2026-11-01: container restarted mid-session -> DB parked in `.same/corrupt-db-backup-24/`, .git
  re-cloned (MohamedMagdy90/email), deps reinstalled, ONE dev server (setsid nohup ... & disown).
- [x] 9a backend: `segment_searches` log, learning loop + quota split, results API, duplicate, rules, steer by chat
- [x] 9b Targeting: Results section + segment detail (search log) + steer box; "All campaigns" board (2026-11-01, NOT pushed)
  - Env 2026-11-01 (2nd restore): DB -> `.same/corrupt-db-backup-25/`, .git re-cloned (b1e8432), deps x3, ONE dev server.
  - [x] contract first: LoopStatus / SegmentRules / SegmentStats / ResultSegment / OfferCard / TargetingResults / SearchLogEntry /
        SegmentDetail / SteerChange / SteerProposal / SteerApplied + 9 api calls + LOOP_LABEL / LOOP_TONE in `lib/v2/targeting.ts`
  - [x] `targeting/Results.tsx` — loop strip, segments board FIRST (status filter chips, fit, found +today, in target, emailed, replies,
        hot, daily share bar, searches left, per-row suggestion Apply / Dismiss, More: log / edit / status / copy), then offers
        side by side (Edit in campaign / Learn again / Copy into another campaign). Phones: one card per segment (no table).
  - [x] `targeting/LoopRules.tsx` — strip + rules dialog (suggest | auto, test-until, scale, pause, bounce, split must = 100)
  - [x] `targeting/SegmentDrawer.tsx` — Overview (verdict, test progress, 6 numbers, definition) · Search log (totals, rejected by
        rule, per-search examples on click, Arabic queries dir=auto) · Companies (-> LeadDrawer). Status / Copy / Edit.
  - [x] `targeting/Steer.tsx` — examples per kind, propose -> tick -> apply -> re-check dry run -> "Re-check them"; disabled +
        link to Agent when /status says no AI key
  - [x] `targeting/useTaxonomy.ts` (moved out of TargetingPanel; re-exported, so Wizard's import still works)
  - [x] TargetingPanel: Results · Market · Segments · Never contact (Results default once segments exist; CampaignView too),
        steer box above Results + Segments, Edit on the board opens the builder (`SegmentsSection initialEditing`).
        Targeting tab on the SHARED filter: All campaigns = board across campaigns + global never-contact.
        `openSegment(cid, sid)` in parts.tsx; Dashboard segment rows use it (drawer opens on that segment).
  - [x] FIX: shared CampaignFilter select text was clipped (py-0 lost to the field's py-2.5) -> `!py-0` (Dashboard/Leads/Targeting)
  - [x] `.same-test/tg-results-test.ts` 48/48 (every contract field against the real routes; SEED_ONLY=1 seeds a demo DB);
        db-test 58/58; both tsc; vite build; biome clean. Screens checked with headless Chromium (dark, light, 390 px, drawer,
        search log, rules, steer) — 0 page errors, 0 px horizontal overflow on phones. Shots in `.same/shots-tmp/9b-*.png`.
  - Chromium without root on this box (Ubuntu 24.04 ARM64): `bunx playwright@1.48.2 install chromium`, then
    `apt-get -o Dir::State::Lists=/tmp/apt/lists -o Dir::Cache=/tmp/apt/cache -o Debug::NoLocking=1 update|download <t64 libs>`,
    `dpkg-deb -x` into /tmp/libs, LD_LIBRARY_PATH=/tmp/libs/usr/lib/aarch64-linux-gnu. Wiped by every restart.
  - [x] PUSHED 79e2479 to main (fast-forward from b1e8432, 14 files; the 4 Same-preview frontend files left out again).
        Staged tree built + booted in isolation first (/tmp/stage: both tsc, vite build, 8 modules, targeting/rules/dashboard 200,
        401 unauth; byte-identical to the commit). Railway deployment 7471855361 success 2026-11-01T10:39:43Z (~31s), health 200.
        GOTCHA: a heredoc commit message lost the emoji line -> amended from a file written with the editor before pushing.
  - [x] LIVE: the Railway frontend service (easygoing-kindness) deployed 79e2479 on the same push; its bundle has
        "Steer by chat", "Numbers and search log", "Learning loop rules", "across campaigns", dna-open-segment, and the
        Dashboard. No Netlify step (the zip I built was deleted).
- [ ] Shell: 8 tabs (Dashboard first), Leads badge, shared campaign filter; all tests, both tsc, vite build, version
- [ ] Phase 6 Leads — cross-campaign People / Companies / Pipeline, filters + facets, saved views, bulk,
      CSV import (5k cap) / export, stage override -> Instantly interest, richer lead panel
- [ ] Phase 7 Sequences — `sequences` table + versions, writer/sender refactor, migration from followUps,
      editor + preview on real leads, starter library, per-step stats (Instantly analytics/steps)
- [ ] Phase 8 Dashboard — needs-you, KPI tiles + deltas, funnel, trend (`campaign_daily` from analytics/daily),
      campaigns + segments tables, capacity, pause-all
- [ ] Phase 9 Targeting results — segments board, search log (`segment_searches`), learning loop + quota split,
      steer by chat
- [ ] Shell: Dashboard first, 8 tabs, shared campaign filter; Campaigns embeds the shared components
- [ ] USER: answer decisions 8-16 (plan §7)
## Old Resend console removed (2026-10-21, pushed to main; Netlify NOT republished)
- [x] Frontend: tabs Overview / Discovery / Contacts / Templates / Send / History / Settings deleted with
      their screens + `lib/csv.ts` + `lib/starters.ts`; `lib/api.ts` = auth + `req` only. Shell = 4 v2 tabs.
      "account" in the brand bar opens `screens/Account.tsx` (change username / password).
- [x] Backend `index.ts` = health, auth, `/api/account`, legacy links, v2 mount, static. Unknown `/api/*` -> 404.
      Deleted: discovery, enrich, leads, repair, resend, template, jobs, crawler/{index,directory,pdf,phones,
      robots,sitemap}. Removed `unpdf`. No discovery worker, no boot-time cleanup jobs.
- [x] KEPT (v2 uses them or Campaigns is contracted to reuse them): auth, config, country (minus backfill),
      search (Company type inlined), crawler/{fetcher,extract,urls,validate,profiles}.
- [x] Legacy links for emails ALREADY sent: GET + POST (RFC 8058 one-click) `/api/unsubscribe?c=` marks the
      contact unsubscribed AND blocks the address in Instantly when connected; `/api/click` redirects only for
      a real `sends.id` and http(s) targets. Open pixel + `/i/:file` image host removed.
- [x] `ensureSchema()` only creates `settings`. Old tables (contacts, sends, templates, domains, email_assets,
      crawled_domains, discovery_sources, discovered_leads) are NOT dropped — data stays in Postgres.
- [ ] Campaigns (C) must exclude old opt-outs: `contacts.status IN ('unsubscribed','bounced')`.
- [x] (void) "Deploy needs a Netlify republish": the frontend is a Railway service that deploys on push.
- [ ] Optional later: drop the old tables in Postgres once nobody needs the data.
---

# Contacts — filter by company + select all / delete all (2026-10-13)
Working on top of the restored 789febf code.
- [x] Backend `contactWhere` gains `company` + `companyMode` (`exact` = case/space-insensitive
      one company, `contains` = substring with LIKE wildcards escaped, `__none__` = no company)
- [x] List, export, bulk delete (`all:true`) and bulk set-category all honour it
- [x] `GET /api/contacts/companies?status&category&search&limit` — names + counts, grouped
      case/space-insensitively, plus `totalCompanies`, `matching`, `noCompany`
- [x] UI: searchable Company picker in the toolbar (counts, "Any company containing …",
      "No company", keyboard nav); click a company name in the table to filter by it
- [x] Company bar above the table: "N contacts at X · Select all N · Delete all N"
- [x] Delete confirm names the company; filter clears after deleting everything under it
- [x] "No contacts match these filters" state (was showing "No contacts yet")
- [x] Verified 21/21 API checks — delete-all at "Acme Trading" removed exactly 8, left
      "Acme Trading W.L.L.", other companies and no-company rows untouched; `100%` literal
- Caught during testing: the bulk-delete endpoint edit hadn't landed the first time, so
  delete-all ignored the company. Re-applied + re-verified. Always run the delete test.
- Local env: workspace snapshot wiped node_modules + .git again and the SQLite file
  (and its pre-restore backup) came back corrupt → parked in `.same/corrupt-db-backup-9/`.
  TWO `concurrently` supervisors were running (two API processes on one SQLite file —
  a corruption cause). Killed both, now exactly one dev server.

# Infinite-scroll directory (tdv.motc.gov.qa) + archive sources

## Verified root cause — tdv.motc.gov.qa/business-directory (1,318 companies, only 1 harvested)
- Drupal 8 view with `views_infinite_scroll`. **3 cards per page, 440 pages** (0-439).
  `items_per_page` is ignored; `/views/ajax` also returns 3.
- Pager uses Drupal's MULTI-pager format `?page=0,1` (`pager_element: 1`).
  `?page=1` alone silently returns page 1 again.
  1. `pageParamOf()` only accepted `^\d+$` → `0,1` unrecognised → no numeric walk.
  2. `withPage()` in discovery.ts wrote `?page=5` → the site returned page 1 → every
     batch re-read the same 3 companies → "0 new" → source declared finished.
- The `rel="next"` href is entity-encoded (`?combine=&amp;…&amp;page=0%2C1`).
  `collectLinks()` never decoded it, so the URL became `amp;page=…` → the
  pagination parameter was lost → page 2 == page 1.
- `useInline` said NO: the page's 3 cards vs. 6 unrelated nav links
  (`/tasmu-digital-valley-services/*-Membership-Form`) failed `distinct >= details*0.6`,
  so the crawler opened membership FORMS instead of reading the cards → 1 lead.
- `registrableDomain("tdv.motc.gov.qa")` returned **"gov.qa"** — every `*.gov.qa`
  site collapsed to the same registrable domain.
- TDV also marks up each company's DESCRIPTION as a second `<h2>`, and the name
  picker takes the last heading → the blurb became the company name.

## Fixes
- [x] `urls.ts`: generic second-level public suffixes (gov/org/net/edu/ac/mil/co/com…
      under a 2-letter ccTLD) → `tdv.motc.gov.qa` → `motc.gov.qa`.
- [x] `directory.ts`: `absUrl()` decodes HTML entities in EVERY href
      (`collectLinks` + `rel=next`) before parsing.
- [x] `directory.ts`: `pageMarkOf` / `setPageValue` understand multi-value page
      params; the moving slot is the last non-zero one. `pageNumberOf` now returns
      `null` (not 0) for "no marker", so a 0-indexed pager isn't unreachable.
- [x] `directory.ts`: `useInline` also wins when the detail links don't match the
      cards' own hrefs (nav links, not listings).
- [x] `directory.ts`: inline mode is STICKY for the rest of a walk — the shell page
      past the end can't fall back to the site menu (that's how the directory's own
      `tdvinfo@mcit.gov.qa` leaked in as a "company").
- [x] `directory.ts`: returns `nextUrl` — the exact next unread page (or `null` at the
      end) — so a walk resumes through ANY pager shape.
- [x] `directory.ts`: `maxListings` soft budget — stops BETWEEN pages, never mid-page,
      so the resume point is always a whole page.
- [x] `directory.ts`: `looksLikeName` rejects prose (>14 words, or two sentences) and
      `pickCardName` ignores headings longer than 160 raw chars.
- [x] `discovery.ts`: directory batches resume from the stored `next_url`; budgets are
      25 pages OR 40 listings, whichever comes first; `walkedOff` (`nextUrl === null`)
      ends the walk; `stalled` now keys off "did we read a page", not cursor maths;
      `withPage`/`initialCursor` are multi-pager aware.
- [x] `db.ts`: `next_url` column + `SQLITE_PATH` override (two processes on one WAL
      file corrupt it — that's what kept trashing `data.sqlite`).

## Archive sources
- [x] `db.ts`: `archived` + `archived_at` on `discovery_sources`.
- [x] Worker scheduling, `getDiscoveryStatus()` counts and the boot report all ignore
      archived sources.
- [x] `GET /api/discovery/sources?archived=1` (+ `archivedCount`),
      `POST …/:id/archive`, `POST …/:id/unarchive`; "Run now" refuses an archived source.
- [x] Discovery UI: an **Archive** action per source, a collapsible **Archived** drawer
      showing type · leads found · where it stopped · when it was archived, with
      **Restore** and permanent delete. Delete now warns and suggests archiving.

## Verified live
- **TDV, 3 batches from page 1** → pages 1-14, 15-28, 29-42 · **125 leads, 0 bad names**,
  89 emails / 116 phones / 97 websites. Resume URL advanced exactly:
  `page=0,14` → `page=0,28` → `page=0,42`.
- **TDV tail (resumed at `page=0,435`)** → walked 435→440, 13 leads, then
  `FINISHED — the last page had no next page`, `exhausted=1`, `next_url=null`.
  No directory-owned contact leaked in.
- **CRA regression** → batch 1 pages 1-5 (48 leads), batch 2 pages 6-9 (40 leads),
  88 leads, 0 bad names — the listing budget keeps batches at ~4 pages as before.
- **Archive API** → archive hides it from the list + every count, `archivedCount:1`,
  "Run now" refused, restore puts it back with `archivedCount:0`.
- 24/24 offline checks (registrable domains, page cursors, name validation).
- backend tsc clean · frontend vite build clean.

---

# Previously shipped (condensed)
- **Repair company names** (`backend/src/repair.ts`): `GET /api/discovery/bad-names`,
  `POST /api/discovery/repair-names`, Discovery banner + live progress;
  `insertDiscovered` self-heals a junk stored name on a later harvest.
- **Full CRA walk**: `pagesRead` (contiguous reads only) drives the cursor, blocked
  pages retry with a doubling cooldown, `productive = extracted >= 2` so the walk
  terminates. 391 leads / 41 pages verified.
- **Directory harvest stored the PHONE as the company name**: locale-aware path
  templating, parent-path detail grouping, card-segmentation `harvestInline`,
  `looksLikeName` + `pickCardName`, chrome filter by page frequency, captcha-page
  detection in `fetcher.ts`.
- **Web search source** (`search.ts` + `runSearchSource`): keywords × country/cities
  query plan walked by cursor, reader-backed so DuckDuckGo's IP block is bypassed.

---

# Todos

## Map area (OSM) source — "Jordan found only 60+ in 3 days"

Measured live against Overpass (Jordan, relation 184818):

| scope | POIs | website | email | phone |
|---|---|---|---|---|
| old query: office/shop/craft | 3,943 | 134 | **61** | 237 |
| new query: + amenity/tourism/healthcare/leisure/industrial | 18,823 | 717 | 391 | 861 |

The 61 emails WERE the entire database. Not a speed problem — a ceiling problem.

- [x] Widen `Companies (general)` to every business key, not just office/shop/craft
- [x] Accept phone as a contact signal (was website/email only)
- [x] Collapse contact keys into one key-regex (81 statements -> 9, no timeouts)
- [x] Deny-list street furniture (ATMs, benches, car parks) that carry contact tags
- [x] Ignore social/profile links in `website` (youtube/facebook were becoming "domains")
- [x] Tile the area into a ~0.6-degree grid; sweep 6 tiles/batch via `cursor`
- [x] Fix bbox ordering ([S,N,W,E] from Nominatim -> [S,W,N,E] for Overpass)
- [x] Probe `out count` once per pass -> `osm_available` (the real ceiling)
- [x] "Run now" on a finished sweep restarts from tile 1
- [x] UI: sweeping · tile n of m / swept the whole area · "N of M on the map"
- [x] Rewrite the modal note that claimed re-scanning "can't surface more"

Verified end-to-end: 12 of 56 tiles (the empty southern desert) -> 132 leads,
43 emails, 77 websites. Old system: 61 emails in 3 days for the whole country.

## Delete/archive/pause left the running batch alive

Delete only removed the DB row. The batch already in flight kept going (a
country sweep is ~70s, a directory batch is minutes) and kept filing leads
under a source that no longer existed — so the bot really was "still active"
after you deleted it.

- [x] Cooperative stop flag (`stopSource` / `stopAllSources`) + DB backstop
- [x] Checkpoint before every OSM tile, directory page and search query
- [x] DELETE, archive and switch-off endpoints now signal the worker
- [x] Bot master switch OFF halts the in-flight batch too
- [x] A stopped sweep keeps its position — resumes at the tile it never reached
- [x] Delete confirm warns when it's mid-scan; toast confirms the stop

Verified: control batch 71s / 6 tiles. Deleting 5s in -> stopped at 11s,
zero leads added after the delete, position preserved.

## Country was blank on approved contacts, and unfilterable in the pool

Leads DID have a country column, and approve DID carry it. Three holes made it
useless:
  a) Directory's Country field was labelled "helps read local phone numbers",
     so it was left blank -> country "" -> approves as NULL
  b) Map area stored the raw pick: "Amman, Amman Governorate, Jordan"
  c) No country column, no country filter; the visible "Country (optional)" box
     is a WRITE override, easily mistaken for a filter. Approve all ignored it.

- [x] `backend/src/country.ts` — canonical names, alias/city-path normalisation,
      ccTLD and dialling-code inference
- [x] All three source runners resolve: source -> domain TLD -> phone code
- [x] Boot backfill repairs existing leads AND contacts (set-based SQL)
- [x] `discoveredWhere` gains a country filter; `__none__` = no country on file
- [x] Approve/reject/delete "all" honour the filter via `filterCountry`
- [x] Country column in the pool; click a value to filter by it
- [x] Country dropdown with per-country counts for the whole tab
- [x] "Approve all N in Qatar -> Contacts" label reflects the filter
- [x] Relabelled the override box; Directory Country hint now tells the truth
- [x] Dropped `.co` from TLD inference (generic startup TLD, not Colombia)

Verified: city paths and aliases normalise, .jo/.com.qa/+962/+974 all infer,
backfill fixed 4/5 legacy rows (the 5th has a local phone + gmail = genuinely
unknowable), and approval carries the country into Contacts.

## Log review — email finding (2026-08-06)

Measured from the posted log: 07:52:21 → 07:58:40 = 379s, ~22 leads = **17s/lead**.
Actual work per lead is 1–3s. **~85% of the loop is idle**, waiting for the next tick.

- [x] Fix 1 — parallel enrichment: batch (12) + worker pool (4) + chain 750ms instead of idling 15s
- [x] Fix 2 — website-bearing leads always fill the batch first, no-site tail only tops up
- [x] Fix 3 — dedup_key UNIQUE race caught and retired like any other duplicate
- [x] Fix 4 — companyNameFromTitle: domain match wins (skipping a bare URL fragment),
      COMPANY_SUFFIX capped at 6 words, address + category tails cut, "Website" stripped
- [x] repairPageTitleNames now also re-selects names with a comma tail, so the
      already-mangled rows get repaired on next boot
- [x] Verified: tsc clean on both files, boots clean

## Web search quality (2026-08-06, v55)

Root cause: the QUERIES, not the filters. "Companies (general)" generated head
terms — "companies", "suppliers", "establishment" — which no operating company
competes for. Page one of "companies Qatar" is structurally directories,
listicles and company-formation agencies.

- [x] Head terms removed; general sweep = portfolio of specific trades + Gulf
      legal suffixes ("trading and contracting W.L.L.", "MEP contractor")
- [x] Query variants: dropped "<kw> in <place> contact" (reads as a question,
      pulls explainers) for "<kw> <place> contact" and quoted "<kw>" <place> email
- [x] isContentTitle(): rejects guides, rankings, B2B directories, news
      headlines, and category phrases ("Companies in Qatar")
- [x] SETUP_BLOCK: company-formation agency cluster (qshield, emerhub, qcfglobal,
      agentsgrp, generisonline, rch, qatarcompanyformation …)
- [x] OFFICIAL_BLOCK: regulators/exchanges/gov/edu (qfc.qa, qe.com.qa)
- [x] rejectContentLeads() + repairEscapedEmails() wired into boot
- [x] BUG: JSON escapes not decoded → "u003einfo@companydata.com" was saved as a
      real address. decodeEntities now handles \uXXXX and \xXX
- [x] REGRESSION FIX: ADDRESS_TAIL matched thousands separators, so
      "List of 15,506 Registered Companies" → "List of 15". Now requires a space
- [x] Validated: 20/20 junk titles rejected, 11/11 real companies kept

## Unmailable addresses: markup glued to the local part
Seen in the pool: `//info@rumaillahgroup.com`, `//sales@sagarsteel.net`,
`%20info@mepeqatar.com`. All three were saved as "likely" contacts.
- Root cause: RFC 5321 permits `/`, `%`, `!`, `=` in a local part, so the old
  `EMAIL_RE` charset and `isValidEmail()` both accepted them. Two sources:
  1. `mailto://info@x.com` — a common authoring slip. `mailto:([^"'>\s?]+)`
     captured the slashes; the text regex did too, since `/` was legal.
  2. `mailto:%20info@x.com` — URL-encoded padding, never decoded.
- [x] `decodeEntities()` decodes `%00`–`%20`/`%7f` to a space before matching
- [x] `EMAIL_RE` local part narrowed to `[a-z0-9._+'-]`, must start/end
      alphanumeric, plus a lookbehind so a match can't start mid-token
- [x] mailto regex skips stray slashes (`mailto:\/*`)
- [x] `cleanEmail()` peels repeated/malformed schemes, percent-decodes, and cuts
      the local part at the last markup separator; domain side sanitised too
- [x] `isValidEmail()` now stricter than RFC on purpose — glue can't pass
- [x] `repairEscapedEmails()` widened from JSON-escapes to every mangled row;
      clashes → duplicate, unsalvageable → email cleared and lead re-queued
- [x] Approve / bulk / manual contact inserts validate before writing to
      `contacts`, so junk can never reach the sender
- [x] Verified: 4 mangled rows repaired, clash deduped, unsalvageable re-queued;
      `first.last+tag@`, `sales_2@steel-works.com.sa`, multi-label ccTLDs intact

## Search source stalled for 16h on one step (rate limit + cursor bug)
Log evidence: `Qatar — step 46/300` repeated hourly from Aug 7 16:11 to Aug 8
08:43. Steps 25, 34, 37, 40, 43 stalled the same way. ~21 plan steps in 2 days.
- ROOT CAUSE: `runBatch` only saved the cursor when `r.okish` was true. A batch
  that ran 2 queries fine and got rate-limited on the 3rd threw away ALL of it.
  Next hour it re-ran the same 2 queries (`+0 new` both), hit the same limit on
  the 3rd, and never moved. `runSearchSource` had computed the right cursor the
  whole time — the caller discarded it.
- Compounding: p2 requests are ~half of all traffic and nearly always `+0 new`,
  and they're what trips the limiter. Blocks were also punished with the
  source's FULL interval (60m) when the engine's ceiling is per-minute.
- [x] Cursor advances by queries actually covered, even on a block; the blocked
      query stays next up (`covered` counter, separate from pages fetched)
- [x] Block backoff 3 → 6 → 12 → 24 → 30m, reset by any progress (`block_streak`
      column added via idempotent migration)
- [x] p2 skipped when p1 returned zero NEW sites — halves request volume
- [x] `SEARCH_BLOCK_SKIP_AFTER=5`: a query refused 5× with zero progress is
      stepped over, so one poisoned entry can't hold a pass hostage
- [x] Switched-off mid-batch no longer shares the `blocked` path (no fake backoff)
- [x] Block message no longer says "add a free JINA key" when one is configured
- [x] Verified by replaying step 46 with p2 permanently blocked: partial progress
      kept (47→48), backoff escalated 3/6/12/24m, step-over fired on the 5th,
      then a clean run covered 3 entries with 2 requests (47→50)

### Still open
- Geographic drift: Gulf city names matching US homonyms (Medina OH, Hail TX)
- OSM map source still sweeping micro-businesses with no websites
- Web search has a structural ceiling (~10 results/query); Directory sources are
  the higher-yield path for volume
- Crawler give-ups are dominated by Cloudflare; a scraping proxy is the only
  real fix for those (`vymaps`, `datanyze`, `muqawil`, `arablocal` …)
- Local dev SQLite corrupts if the bun process is SIGKILLed while holding the
  WAL. Shut the dev server down with plain `kill`, never `kill -9`.

## Resend Insights — sender-domain alignment (2026-10-06)
Resend flagged: (1) link URLs != sending domain (all wrapped through
`email-production-3c14.up.railway.app`), (2) images on `cdn.prod.website-files.com`
+ open pixel on railway.app.
- [x] `domains.tracking_host` (e.g. `t.dna-erp.com`) — must be the sending domain or a subdomain
- [x] Send job: click / open pixel / unsubscribe / List-Unsubscribe use the domain's tracking host (falls back to App URL)
- [x] Images re-hosted: `<img src>` -> `https://<tracking host>/i/<sha256-20>.<ext>`; `email_assets` maps id->URL,
      `/i/:file` serves ONLY registered ids (not an open proxy), raster only (no SVG), 12h memory cache, stale-on-error
- [x] `POST /api/domains/check-tracking` — verifies `https://<host>/api/health` reaches this backend
- [x] Settings: tracking-host field + Check + setup steps in domain modal; status line on each domain card
- [x] Send log warns per domain that has no tracking host
- [ ] USER: Railway -> backend service -> Custom Domain `t.<sending-domain>` + CNAME at DNS, then set it in Settings
- [ ] USER: change `mailto:inquiry@dna.systems` in templates (still flagged — a mailto can't be redirected)
- Note: Railway Hobby = 2 custom domains per service
- Local: data.sqlite was already corrupt on workspace restore -> moved to `.same/corrupt-db-backup-8/`; fresh DB created

## AI provider keys failing on Test & connect (2026-10-24, local only — NOT pushed)
- [x] Gemini 404: Google closed gemini-2.5-flash / -flash-lite to new keys. Defaults now
      gemini-3.8-flash (writing/search) + gemini-3.5-flash-lite (classify/test). Gemini 3 uses
      thinkingLevel: Flash-Lite "minimal", Flash "low" (3.8 Flash ERRORS on "minimal").
- [x] OpenRouter 404: llama-3.3-70b-instruct:free went paid. Default now `openrouter/free` (router).
- [x] Groq 400 "Failed to validate JSON": key test gave gpt-oss only 50 tokens, reasoning ate them.
      Test now 512 tokens; gpt-oss calls send reasoning_effort=low (+ reasoning_format=hidden on Groq).
- [x] RETIRED_MODELS in llm.ts: a saved override holding a withdrawn model name is ignored.
- [x] tsc clean; cp/db/ld/sq/tg suites 47+48+45+39+72 = 251/251.
- [ ] Google Search grounding is NOT on the Gemini free tier for 3.x models (pricing page:
      "Not available" free; paid = 5,000 searches/mo free then $14/1k). Campaign discovery needs
      billing enabled on the AI Studio project. Verify with a real key.
- [x] PUSHED 4217ac8 to main (fast-forward from f2b0706, llm.ts only — frontend Same-preview edits
      left out on purpose). Railway deployment 7295543026 success 2026-10-24T07:18:35Z (~65s).
      Health 200 direct + via Netlify proxy. No stray deployment this time.
- [ ] USER: Test & connect each key on the LIVE app too (production keys live in Railway Postgres,
      separate from the local dev DB).
- Local dev DB was corrupted by the workspace snapshot (bytes >= 0x80 replaced by U+FFFD; same
  damage in every older *.corrupt copy). Moved to backend/.backup/*.corrupt-2026-10-24T07-00-38Z,
  fresh DB created. Run ONE `bun run dev` only — 3 API processes were sharing one WAL file.

## Autofill into key fields (2026-10-24) — pushed with 150fd16
- [x] Browser filled the app login (dnaadmin) into Reacher URL + secret (text+password = login form).
      Reacher URL type=url autoComplete=url; secrets/keys autoComplete=new-password + data-1p-ignore,
      data-lpignore, data-bwignore (Agent.tsx Reacher + KeyRow, Mailboxes.tsx Instantly). tsc + build OK.
- [x] Shipped with the next push (the frontend IS auto-deployed, as a Railway service).

## Reacher -> No2Bounce (2026-10-24) — PUSHED 150fd16, Railway deployment 7296055484 success 08:12:35Z
- [x] verify.ts: No2Bounce client (POST /v2/n2b_validate_email -> trackingId -> poll GET; header apitoken).
      scoreStatus Valid/Invalid/Catch-All/Disposable/Unknown mapped to valid/invalid/catch_all/invalid/unknown.
      Built-in checks first (no credit). Errors/timeouts NOT cached; pending trackingIds reused (no double charge).
      Old builtin 'no verifier' cache rows re-checked once a token exists. Setting no2bounce_api_key / env NO2BOUNCE_API_KEY.
- [x] testNo2Bounce: /v2/n2b_validate_token (200 = ok); live API answers a bad token with 500 there, so it falls back
      to a fake-trackingId lookup ('invalid or expired' = bad token). No credit used.
- [x] Finder stops probing on verifier error (keeps best guess); qualify holds (12 h retry) instead of skipping.
- [x] readiness.reacher -> readiness.verifier (backend + Wizard/parts). Agent: VerifierCard (KeyRow, target no2bounce).
- [x] .same-test/n2b-test.ts 34/34 (needs N2B_POLL_SCALE=0.002); cp/db/ld/sq/tg 251/251; both tsc clean; vite build OK.
- [ ] USER: save the No2Bounce token on the LIVE app, Test & connect.
- Note: old reacher_url / reacher_secret settings rows are left in the DB, unread.
