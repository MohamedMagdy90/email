// Service health feature module, loaded by v2/index.ts.
//   register(app)  GET  /api/v2/health            every service + the problems that stop the work
//                  POST /api/v2/health/check      run the free checks now (keys, credits)
//                  POST /api/v2/health/:id/retry  check one service, put its waiting leads back in line
//   start()        canaries + alerts every minute, free checks every 30 minutes
import type { Context, Hono } from "hono";
import { SERVICE_IDS, clearHealthCache, ensureHealthTables, healthView, probeAll, retryService, startHealthWorker, type ServiceId } from "./service";

function fail(c: Context, e: unknown) {
  console.error(`[health] ${String((e as any)?.stack || e)}`);
  return c.json({ error: String((e as any)?.message || e) }, 500);
}

export async function register(app: Hono) {
  await ensureHealthTables();
  const base = "/api/v2/health";

  app.get(base, async (c) => {
    try {
      return c.json(await healthView());
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post(`${base}/check`, async (c) => {
    try {
      await probeAll();
      return c.json(await healthView({ fresh: true }));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post(`${base}/:id/retry`, async (c) => {
    const id = c.req.param("id") === "anymail_cap" ? "anymail" : c.req.param("id");
    if (!SERVICE_IDS.includes(id as ServiceId)) return c.json({ error: "Unknown service." }, 404);
    try {
      const r = await retryService(id as ServiceId);
      clearHealthCache();
      return c.json({ ...r, view: await healthView({ fresh: true }) });
    } catch (e) {
      return fail(c, e);
    }
  });
}

export function start() {
  startHealthWorker();
}
