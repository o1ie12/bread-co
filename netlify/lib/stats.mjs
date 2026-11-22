// Pure aggregation for the admin Stats tab. No Blobs here, so it can be tested with plain Node.
const custKey = (o) => String(o.email || "").trim().toLowerCase() || String(o.name || "").trim().toLowerCase();

// weeks: the menu weeks in menu order. ordersByWeek: { [weekId]: order[] }. Cancelled orders are ignored.
export function buildStats(weeks, ordersByWeek) {
  const seen = new Set(); // customers from earlier weeks
  const weeksSeen = new Map(); // customer -> number of weeks ordered
  let totOrders = 0, totLoaves = 0, totRevenue = 0;

  const out = weeks.map((w) => {
    const live = (ordersByWeek[w.id] || []).filter((o) => o.status !== "cancelled");
    const items = w.items || [];
    const breads = new Map(items.map((it) => [it.id, { zh: it.zh, en: it.en, sold: 0, stock: it.stock ?? null }]));
    let loaves = 0, revenue = 0, unpaidOrders = 0, unpaidAmount = 0;
    const custs = new Set();

    for (const o of live) {
      revenue += o.total || 0;
      if (o.status === "new") {
        unpaidOrders++;
        unpaidAmount += o.total || 0;
      }
      const k = custKey(o);
      if (k) custs.add(k);
      for (const l of o.items || []) {
        const n = Number(l.qty) || 0;
        loaves += n;
        if (!breads.has(l.id)) breads.set(l.id, { zh: l.zh, en: l.en, sold: 0, stock: null }); // bread no longer on the menu
        breads.get(l.id).sold += n;
      }
    }

    let returning = 0;
    for (const k of custs) {
      if (seen.has(k)) returning++;
      weeksSeen.set(k, (weeksSeen.get(k) || 0) + 1);
    }
    const newCustomers = custs.size - returning;
    for (const k of custs) seen.add(k);

    const stockKnown = items.length > 0 && items.every((it) => it.stock != null);
    const totalStock = stockKnown ? items.reduce((s, it) => s + it.stock, 0) : null;
    totOrders += live.length;
    totLoaves += loaves;
    totRevenue += revenue;

    return {
      week: w.id,
      delivery: w.delivery ?? null,
      orders: live.length,
      loaves,
      totalStock,
      sellThrough: totalStock ? Math.round((loaves / totalStock) * 1000) / 10 : null,
      revenue,
      unpaidOrders,
      unpaidAmount,
      newCustomers,
      returningCustomers: returning,
      breads: [...breads.values()],
    };
  });

  const unique = weeksSeen.size;
  const repeat = [...weeksSeen.values()].filter((n) => n >= 2).length;
  return {
    weeks: out,
    totals: {
      orders: totOrders,
      loaves: totLoaves,
      revenue: totRevenue,
      uniqueCustomers: unique,
      repeatCustomers: repeat,
      repeatRate: unique ? Math.round((repeat / unique) * 1000) / 10 : null,
    },
  };
}
