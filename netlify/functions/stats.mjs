import { isAdmin, json } from "../lib/auth.mjs";
import { loadConfig, ordersStore } from "../lib/data.mjs";
import { buildStats } from "../lib/stats.mjs";

// Read-only: reads the menu and every week's orders, changes nothing.
export default async (req) => {
  if (req.method !== "GET") return json({ error: "Not found" }, 404);
  if (!(await isAdmin(req))) return json({ error: "Wrong password" }, 401);
  try {
    const cfg = await loadConfig();
    const store = ordersStore();
    const ordersByWeek = {};
    for (const w of cfg.weeks) {
      const { blobs } = await store.list({ prefix: `orders/${w.id}/` });
      ordersByWeek[w.id] = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
    }
    return json(buildStats(cfg.weeks, ordersByWeek));
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
};

export const config = { path: "/api/admin/stats" };
