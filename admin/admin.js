import { wallToEpoch } from "../shared/time.js";

const $ = (s) => document.querySelector(s);
const SWATCHES = ["#3a2216", "#a9581f", "#cf8a38", "#d9a35f", "#e3bf73", "#e6d8ba", "#8a9468", "#6b7140", "#7a2e3a", "#c9b79a"];
const ZONES = [
  ["Asia/Taipei", "Taipei (UTC+8)"], ["Asia/Hong_Kong", "Hong Kong"], ["Asia/Singapore", "Singapore"], ["Asia/Tokyo", "Tokyo"],
  ["America/Los_Angeles", "Los Angeles / Vancouver"], ["America/Denver", "Denver"], ["America/Chicago", "Chicago"],
  ["America/New_York", "New York / Toronto"], ["Europe/London", "London"], ["Australia/Sydney", "Sydney"],
];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const rid = (p) => p + Math.random().toString(36).slice(2, 8);

let cfg = { v: 2, timezone: "Asia/Taipei", paymentNote: "", weeks: [] };
let pw = sessionStorage.getItem("bc-pw") || "";
let dirty = false;

/* ───────────── helpers ───────────── */

const pad = (n) => String(n).padStart(2, "0");
const toDT = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toD = (d) => toDT(d).slice(0, 10);
const parse = (s) => {
  const [d, t = "00:00"] = s.split("T");
  const [y, m, dd] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  return new Date(y, m - 1, dd, hh, mm);
};
const fmt = (s) => parse(s).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" });
const money = (n) => (n == null ? "" : `NT$${Number.isInteger(n) ? n : n.toFixed(2)}`);
const closesAt = (w) => wallToEpoch(w.deadline, cfg.timezone);

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "x-admin-password": pw, ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status });
  return data;
}

function setStatus(text, cls = "") {
  const el = $("#status");
  el.textContent = text;
  el.className = cls;
}
function markDirty(on = true) {
  dirty = on;
  $("#save").disabled = !on;
  if (on) setStatus("Unsaved changes");
}
addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});

/* ───────────── login ───────────── */

async function unlock(password) {
  pw = password;
  await api("/api/auth");
  sessionStorage.setItem("bc-pw", pw);
  const saved = await fetch("/api/weeks", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
  cfg = saved.v === 2 && saved.weeks ? saved : await fetch("/data/weeks.json").then((r) => r.json()).catch(() => cfg);
  cfg.weeks.sort((a, b) => a.deadline.localeCompare(b.deadline));
  $("#gate").hidden = true;
  $("#app").hidden = false;
  initSettings();
  renderMenu();
  pickDefaultWeek();
  loadOrders();
}

$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#login-msg").textContent = "";
  try {
    await unlock($("#pw").value);
  } catch (err) {
    $("#login-msg").textContent = err.status === 401 ? "Wrong password." : err.message;
  }
});
if (pw) unlock(pw).catch(() => sessionStorage.removeItem("bc-pw"));

/* ───────────── tabs ───────────── */

function showTab(name) {
  for (const t of ["orders", "menu", "stats"]) {
    $(`#view-${t}`).hidden = t !== name;
    $(`#tab-${t}`).classList.toggle("on", t === name);
  }
  $("#savebar").hidden = name !== "menu";
  $("#app").classList.toggle("wide", name !== "menu");
  if (name === "orders") loadOrders();
  if (name === "stats") loadStats();
}
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

/* ───────────── MENU: settings ───────────── */

function initSettings() {
  const zones = ZONES.some(([z]) => z === cfg.timezone) ? ZONES : [[cfg.timezone, cfg.timezone], ...ZONES];
  $("#tz").innerHTML = zones.map(([z, n]) => `<option value="${esc(z)}"${z === cfg.timezone ? " selected" : ""}>${esc(n)}</option>`).join("");
  $("#pay").value = cfg.paymentNote || "";
}
$("#tz").addEventListener("change", (e) => {
  cfg.timezone = e.target.value;
  markDirty();
  renderMenu();
});
$("#pay").addEventListener("input", (e) => {
  cfg.paymentNote = e.target.value;
  markDirty();
});

/* ───────────── MENU: render ───────────── */

function badge(i) {
  const now = Date.now();
  const w = cfg.weeks[i];
  if (w.page) return closesAt(w) > now ? [`Live at /${w.page}`, "live"] : ["Past", ""];
  const upcoming = cfg.weeks.map((w, n) => [w, n]).filter(([w]) => !w.page && closesAt(w) > now).map(([, n]) => n);
  if (!upcoming.includes(i)) return ["Past", ""];
  if (upcoming[0] === i) return ["Live now · this week", "live"];
  if (upcoming[1] === i) return ["Next week", ""];
  return ["Later", ""];
}

function itemHTML(it, wi, ii) {
  const thumb = it.img ? `background-image:url('${esc(it.img)}')` : `background:${esc(it.tone)}`;
  return `
    <div class="item" data-w="${wi}" data-i="${ii}">
      <label class="photo"><span class="thumb" style="${thumb}" data-t="${it.img ? "" : "Add photo"}"></span><input type="file" accept="image/*"></label>
      <div class="fields">
        <label>中文名稱<input class="zh" data-f="zh" value="${esc(it.zh)}" placeholder="例如：巧克力麵包"></label>
        <label>English name<input data-f="en" value="${esc(it.en)}" placeholder="e.g. Chocolate Bread"></label>
        <div class="pair">
          <label>Price (NT$)<input data-f="price" type="number" min="0" step="0.5" inputmode="decimal" value="${it.price ?? ""}" placeholder="40"></label>
          <label>Stock (empty = unlimited)<input data-f="stock" type="number" min="0" step="1" inputmode="numeric" value="${it.stock ?? ""}" placeholder="10"></label>
        </div>
        <label>Contents / description (optional)<input data-f="desc" value="${esc(it.desc || "")}" maxlength="160" placeholder="例如：1 個瑪德蓮、2 個麵包 · 1 madeleine, 2 breads"></label>
        <div class="pair">
          <label>Crossed-out value NT$ (optional)<input data-f="was" type="number" min="0" step="1" inputmode="numeric" value="${it.was ?? ""}" placeholder="e.g. 500"></label>
          <label>Badge (optional)<input data-f="badge" value="${esc(it.badge || "")}" maxlength="30" placeholder="最划算 · Best value"></label>
        </div>
        <div>
          <label style="margin-bottom:8px">Colour (shown until a photo is added)</label>
          <div class="swatches">${SWATCHES.map((c) => `<button type="button" class="sw${c === it.tone ? " on" : ""}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join("")}</div>
        </div>
      </div>
      <div class="item-end">
        ${it.img ? `<button type="button" class="link-btn" data-act="rm-photo">Remove photo</button>` : "<span></span>"}
        <button type="button" class="x" data-act="rm-item" title="Remove bread" aria-label="Remove bread">×</button>
      </div>
    </div>`;
}

function renderMenu() {
  $("#weeks").innerHTML = cfg.weeks
    .map((w, wi) => {
      const [text, cls] = badge(wi);
      return `
      <article class="week${text === "Past" ? " past" : ""}" data-w="${wi}">
        <div class="wk-head">
          <div><span class="badge ${cls}">${text}</span><h2>Delivery ${esc(fmt(w.delivery))}</h2></div>
          <button type="button" class="link-btn" data-act="del-week">Delete week</button>
        </div>
        <div class="dates">
          <label>Order deadline<input type="datetime-local" data-d="deadline" value="${esc(w.deadline)}"></label>
          <label>Delivery day<input type="date" data-d="delivery" value="${esc(w.delivery)}"></label>
        </div>
        <div class="dates">
          <label>Title (optional, replaces "本週麵包 · This week")<input data-d="title" value="${esc(w.title || "")}" maxlength="40" placeholder="聖誕市集 · Christmas Market"></label>
          <label>Pick-up note (optional, replaces "delivered morning")<input data-d="pickup" value="${esc(w.pickup || "")}" maxlength="160" placeholder="12/16 (三) 下午 · Morrison Academy"></label>
          <label>Own page (optional, e.g. christmas → /christmas; leave empty for the weekly page)<input data-d="page" value="${esc(w.page || "")}" maxlength="30" placeholder="christmas"></label>
          <label class="check"><input type="checkbox" data-d="announce" ${w.announce ? "checked" : ""}> Announce on the home page (pop-up + link to this page)</label>
          <label>Large cards (optional; the rest show as "Singles")<input data-d="featured" type="number" min="1" step="1" inputmode="numeric" value="${w.featured ?? ""}" placeholder="all"></label>
        </div>
        ${w.items.map((it, ii) => itemHTML(it, wi, ii)).join("")}
        <button type="button" class="btn ghost add-bread" data-act="add-item">+ Add a bread</button>
      </article>`;
    })
    .join("");
}

/* ───────────── MENU: editing ───────────── */

const wkOf = (el) => cfg.weeks[+el.closest(".week").dataset.w];
const itOf = (el) => wkOf(el).items[+el.closest(".item").dataset.i];
const numOrNull = (v, int) => (v === "" || v == null ? null : int ? Math.max(0, Math.floor(Number(v))) : Math.max(0, Number(v)));

$("#weeks").addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.f) {
    const f = t.dataset.f;
    itOf(t)[f] = f === "price" || f === "was" ? numOrNull(t.value, false) : f === "stock" ? numOrNull(t.value, true) : t.value;
    markDirty();
  } else if (t.dataset.d) {
    wkOf(t)[t.dataset.d] = t.type === "checkbox" ? t.checked : t.dataset.d === "featured" ? numOrNull(t.value, true) : t.dataset.d === "page" ? t.value.toLowerCase().replace(/[^a-z0-9-]/g, "") : t.value;
    markDirty();
  }
});

// re-sort and refresh badges once a date has been chosen
$("#weeks").addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.d) {
    if (!t.value) return;
    cfg.weeks.sort((a, b) => a.deadline.localeCompare(b.deadline));
    renderMenu();
  } else if (t.type === "file" && t.files[0]) {
    await upload(t);
  }
});

$("#weeks").addEventListener("click", (e) => {
  const sw = e.target.closest(".sw");
  if (sw) {
    itOf(sw).tone = sw.dataset.c;
    markDirty();
    return renderMenu();
  }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "add-item") {
    const w = wkOf(b);
    if (w.items.length >= 16) return;
    w.items.push({ id: rid("i"), zh: "", en: "", tone: SWATCHES[w.items.length % SWATCHES.length], img: "", price: null, stock: null });
  } else if (act === "rm-item") {
    const w = wkOf(b);
    if (w.items.length <= 1) return;
    if (!confirm("Remove this bread? Any orders already placed for it stay in the Orders list.")) return;
    w.items.splice(+b.closest(".item").dataset.i, 1);
  } else if (act === "rm-photo") {
    itOf(b).img = "";
  } else if (act === "del-week") {
    if (!confirm("Delete this whole week? Orders already placed for it stay stored but won't be shown here.")) return;
    cfg.weeks.splice(+b.closest(".week").dataset.w, 1);
  }
  markDirty();
  renderMenu();
});

// One-click Christmas market week (prices and counts from the Nov 29 plan; edit before saving)
const XMAS = () => ({
  id: "xmas2026",
  deadline: "2026-12-13T22:00",
  delivery: "2026-12-16",
  title: "聖誕市集 · Christmas Market",
  page: "christmas",
  announce: false,
  pickup: "12/16 (三) 下午 · Morrison Academy 聖誕市集",
  featured: 3,
  items: [
    ["lux", "聖誕限定豪華禮", "Christmas Deluxe Bag", 350, 410, 6, "瑪德蓮 2 份、草莓大福 1 份（2 入）、杜拜巧克力 1 份（2 入）· 2 madeleines, 1 box of strawberry daifuku (2 pcs), 1 box of Dubai chocolate (2 pcs)", "最划算 · Best value", "#7a2e3a", "/images/xmas/dubai.jpg"],
    ["share", "聖誕分享包", "Sharing Bag", 250, 285, 8, "瑪德蓮 2 份、黑白配 1 份（大福、杜拜各 1 入）· 2 madeleines, 1 strawberry daifuku + 1 Dubai chocolate", "", "#a9581f", "/images/xmas/dubai-cut.jpg"],
    ["taste", "嚐鮮包", "Taster Bag", 150, 170, 6, "瑪德蓮 1 份、草莓大福 1 份（2 入）、$40 麵包 1 份（口味隨機）· 1 madeleine, 1 box of strawberry daifuku (2 pcs), 1 bread", "", "#d9a35f", "/images/xmas/daifuku.jpg"],
    ["class", "班級派對包", "Class Party Pack", 350, 400, 4, "$40 麵包 10 份（口味混搭），班級聖誕派對用 · 10 breads, mixed, for a class party", "團購 · For classes", "#cf8a38"],
    ["madeleine", "瑪德蓮", "Madeleine", 80, null, 20, "蜂蜜檸檬或伯爵茶，隨機 · Honey lemon or earl grey", "", "#e3bf73", "/images/xmas/madeleine.jpg"],
    ["pair", "黑白配", "Daifuku + Dubai Pair", 130, null, 5, "草莓大福、杜拜巧克力各 1 入 · One of each", "", "#3a2216", "/images/xmas/dubai-cut.jpg"],
    ["dubai", "杜拜巧克力", "Dubai Chocolate", 150, null, 2, "一份 2 入 · 2 pieces", "", "#3a2216", "/images/xmas/dubai.jpg"],
    ["daifuku", "草莓大福", "Strawberry Daifuku", 100, null, 2, "一份 2 入 · 2 pieces", "", "#e6d8ba", "/images/xmas/daifuku.jpg"],
    ["salt", "鹽可頌", "Salt Croissant", 50, null, 19, "", "", "#c9b79a"],
    ["scallion", "蔥麵包", "Scallion Bread", 50, null, 19, "", "", "#6b7140"],
    ["matcha", "抹茶紅豆麵包", "Matcha Red Bean Bread", 40, null, 15, "", "", "#8a9468"],
    ["pineapple", "菠蘿麵包", "Pineapple Bun", 40, null, 15, "", "", "#cf8a38"],
    ["choco", "巧克力麵包", "Chocolate Bread", 40, null, 15, "", "", "#3a2216"],
    ["pumpkin", "南瓜葡萄乾麵包", "Pumpkin Raisin Bread", 40, null, 15, "", "", "#cf8a38"],
  ].map(([id, zh, en, price, was, stock, desc, badge, tone, img = ""]) => ({ id: "x-" + id, zh, en, price, was, stock, desc, badge, tone, img })),
});
$("#add-xmas")?.addEventListener("click", () => {
  if (cfg.weeks.some((w) => w.id === "xmas2026")) return setStatus("The Christmas week is already in the list", "err");
  cfg.weeks.push(XMAS());
  cfg.weeks.sort((a, b) => a.deadline.localeCompare(b.deadline));
  markDirty();
  renderMenu();
  setStatus("Christmas week added. Check it, then press Save menu.", "ok");
  document.querySelector('.week[data-w="' + cfg.weeks.findIndex((w) => w.id === "xmas2026") + '"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
});

$("#add-week").addEventListener("click", () => {
  const last = cfg.weeks[cfg.weeks.length - 1];
  const base = last ? parse(last.deadline) : new Date();
  const dl = new Date(base);
  dl.setDate(dl.getDate() + 7);
  if (!last) dl.setHours(17, 0, 0, 0);
  const dv = last ? parse(last.delivery) : new Date(dl);
  dv.setDate(dv.getDate() + (last ? 7 : 2));
  cfg.weeks.push({
    id: rid("w"),
    deadline: toDT(dl),
    delivery: toD(dv),
    items: [0, 1, 2].map((n) => ({ id: rid("i"), zh: "", en: "", tone: SWATCHES[(n * 3) % SWATCHES.length], img: "", price: null, stock: null })),
  });
  markDirty();
  renderMenu();
  document.querySelector(".week:last-of-type")?.scrollIntoView({ behavior: "smooth", block: "center" });
});

/* ───────────── photos ───────────── */

// Shrink to max 1400px and re-encode as JPEG so uploads stay small and fast on a phone
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that image"))), "image/jpeg", 0.86);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("Couldn't read that image"));
    img.src = URL.createObjectURL(file);
  });
}

async function upload(input) {
  const it = itOf(input);
  try {
    setStatus("Uploading photo…");
    const blob = await shrink(input.files[0]);
    const { url } = await api("/api/photo", { method: "POST", headers: { "content-type": "image/jpeg" }, body: blob });
    it.img = url;
    markDirty();
    renderMenu();
  } catch (err) {
    setStatus(err.message, "err");
  }
}

/* ───────────── MENU: save ───────────── */

$("#save").addEventListener("click", async () => {
  for (const w of cfg.weeks) {
    if (!w.deadline || !w.delivery) return setStatus("Every week needs a deadline and delivery day", "err");
    if (w.items.some((it) => !it.zh.trim())) return setStatus("Every bread needs a Chinese name", "err");
  }
  cfg.weeks.sort((a, b) => a.deadline.localeCompare(b.deadline));
  try {
    setStatus("Saving…");
    $("#save").disabled = true;
    await api("/api/weeks", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(cfg) });
    markDirty(false);
    setStatus("Saved — the site is updated", "ok");
    renderMenu();
    fillWeekSelect();
  } catch (err) {
    $("#save").disabled = false;
    setStatus(err.status === 401 ? "Password no longer valid — reload" : err.message, "err");
  }
});

/* ───────────── ORDERS ───────────── */

let orders = [];
let sold = {};
let weekId = "";

function fillWeekSelect() {
  const sel = $("#ord-week");
  sel.innerHTML = cfg.weeks
    .map((w) => `<option value="${esc(w.id)}">${esc(fmt(w.delivery))} delivery · ${esc(w.items.map((i) => i.zh).join("、"))}</option>`)
    .join("");
  sel.value = weekId || cfg.weeks[0]?.id || "";
}

function pickDefaultWeek() {
  const now = Date.now();
  const live = cfg.weeks.find((w) => closesAt(w) > now) || cfg.weeks[cfg.weeks.length - 1];
  weekId = live?.id || "";
  fillWeekSelect();
}

$("#ord-week").addEventListener("change", (e) => {
  weekId = e.target.value;
  loadOrders();
});
$("#ord-refresh").addEventListener("click", loadOrders);

async function loadOrders() {
  if (!weekId) {
    $("#ord-summary").innerHTML = "";
    $("#ord-list").innerHTML = `<p class="empty">No weeks yet. Add one in the Menu tab.</p>`;
    return;
  }
  try {
    const out = await api(`/api/admin/orders?week=${encodeURIComponent(weekId)}`);
    orders = out.orders;
    sold = out.sold;
    renderOrders();
  } catch (err) {
    $("#ord-list").innerHTML = `<p class="empty err">${esc(err.message)}</p>`;
  }
}
setInterval(() => {
  if (!document.hidden && !$("#app").hidden && !$("#view-orders").hidden) loadOrders();
}, 30000);

// What each bundle is made of, counted in pieces. Items not listed here count as themselves.
// Taster Bag uses a full 2-piece daifuku (Mom only makes daifuku in pairs, decided Dec 11).
const PIECES = {
  mad: ["瑪德蓮", "Madeleine (份)"],
  daifuku: ["草莓大福", "Strawberry daifuku (pieces)"],
  dubai: ["杜拜巧克力", "Dubai chocolate (pieces)"],
  any40: ["$40 麵包（口味隨機）", "NT$40 bread, any flavour"],
};
const RECIPES = {
  "x-lux": { mad: 2, daifuku: 2, dubai: 2 },
  "x-share": { mad: 2, daifuku: 1, dubai: 1 },
  "x-taste": { mad: 1, daifuku: 2, any40: 1 },
  "x-class": { any40: 10 },
  "x-madeleine": { mad: 1 },
  "x-pair": { daifuku: 1, dubai: 1 },
  "x-dubai": { dubai: 2 },
  "x-daifuku": { daifuku: 2 },
};

function piecesBox(week) {
  const items = week?.items || [];
  if (!items.some((it) => RECIPES[it.id] && (sold[it.id] || 0) > 0)) return "";
  const tot = {};
  const from = {};
  const add = (key, n, src) => {
    tot[key] = (tot[key] || 0) + n;
    (from[key] ||= []).push(src);
  };
  for (const it of items) {
    const n = sold[it.id] || 0;
    if (!n) continue;
    const r = RECIPES[it.id];
    if (!r) { add(it.id, n, `${n}`); continue; }
    for (const [k, per] of Object.entries(r)) add(k, n * per, per === 1 ? `${esc(it.en)} ${n}` : `${esc(it.en)} ${n} × ${per}`);
  }
  const label = (k) => PIECES[k] || (() => { const it = items.find((i) => i.id === k); return [it?.zh || k, it?.en || ""]; })();
  const order = [...Object.keys(PIECES), ...items.filter((it) => !RECIPES[it.id]).map((it) => it.id)];
  const rows = order.filter((k) => tot[k]).map((k) => {
    const [zh, en] = label(k);
    const src = PIECES[k] ? `<small>${from[k].join(" + ")}</small>` : "";
    return `<div class="sum-row"><span class="s-n">${esc(zh)}<small>${esc(en)}</small>${src}</span><span class="s-bar"></span><span class="s-c"><b>${tot[k]}</b></span></div>`;
  });
  return `
    <div class="week summary">
      <div class="sum-head"><div><p class="label">Pieces to make</p></div>
        <div class="sum-tot">bundles split into pieces · cancelled orders not counted</div></div>
      ${rows.join("")}
    </div>`;
}

function renderOrders() {
  const week = cfg.weeks.find((w) => w.id === weekId);
  const live = orders.filter((o) => o.status !== "cancelled");
  const revenue = live.reduce((s, o) => s + (o.total || 0), 0);

  // what to bake: per bread, taken vs stock
  const rows = (week?.items || []).map((it) => {
    const n = sold[it.id] || 0;
    const pct = it.stock ? Math.min(100, Math.round((n / it.stock) * 100)) : 0;
    return `<div class="sum-row"><span class="s-n">${esc(it.zh)}<small>${esc(it.en)}</small></span>
      <span class="s-bar"><i style="width:${it.stock ? pct : 0}%"></i></span>
      <span class="s-c"><b>${n}</b>${it.stock != null ? ` / ${it.stock}` : ""}</span></div>`;
  });
  $("#ord-summary").innerHTML = `
    <div class="week summary">
      <div class="sum-head"><div><p class="label">To bake</p></div>
        <div class="sum-tot"><b>${live.length}</b> orders${revenue ? ` · <b>${money(revenue)}</b>` : ""}</div></div>
      ${rows.join("")}
    </div>${piecesBox(week)}`;

  if (!orders.length) {
    $("#ord-list").innerHTML = `<p class="empty">No orders yet for this week.</p>`;
    return;
  }
  const when = (o) => new Date(o.at).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const mailLine = (o) =>
    o.email
      ? `<div class="mail ${esc(o.emailStatus || "off")}">${o.emailStatus === "sent" ? "✓ confirmation sent" : o.emailStatus === "failed" ? "✕ email failed" : "no confirmation sent"} · <button type="button" class="link-btn" data-resend="${o.no}">${o.emailStatus === "sent" ? "resend" : "send"}</button></div>`
      : "";
  const trs = orders
    .map(
      (o) => `
      <tr class="order${o.status === "cancelled" ? " cancelled" : ""}" data-no="${o.no}">
        <td class="c-no"><b>${String(o.no).padStart(3, "0")}</b><small>${esc(when(o))}</small>${o.status !== "cancelled" ? `<button type="button" class="link-btn" data-edit="${o.no}">Edit</button>` : ""}</td>
        <td class="c-name">${esc(o.name)}</td>
        <td class="c-email">${esc(o.email || o.contact || "")}${mailLine(o)}</td>
        <td class="c-order">${o.items.map((i) => `<div><b>${i.qty}×</b> ${esc(i.zh)}${i.en ? ` <small>${esc(i.en)}</small>` : ""}</div>`).join("")}${o.total != null ? `<div class="amt">${money(o.total)}</div>` : ""}</td>
        <td class="c-pay">${o.payment === "cash" ? "In-person cash" : o.payment === "bank" ? "Bank transfer" + (o.transferLast5 ? `<small>…${esc(o.transferLast5)}</small>` : "") : esc(o.payment || "")}</td>
        <td class="c-note">${o.address ? esc(o.address) + (o.note ? " · " : "") : ""}${esc(o.note || "")}</td>
        <td class="c-status"><select class="o-status" aria-label="Status">${["new", "paid", "delivered", "cancelled"].map((s) => `<option value="${s}"${s === o.status ? " selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select></td>
      </tr>`
    )
    .join("");
  $("#ord-list").innerHTML = `
    <div class="sheet-wrap"><table class="sheet">
      <thead><tr><th>#</th><th>Name</th><th>Email</th><th>Order</th><th>Payment</th><th>Notes</th><th>Status</th></tr></thead>
      <tbody>${trs}</tbody>
    </table></div>`;
}

$("#ord-list").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-resend]");
  if (!b) return;
  b.textContent = "Sending…";
  b.disabled = true;
  try {
    const out = await api("/api/admin/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ week: weekId, no: Number(b.dataset.resend), action: "resend" }) });
    if (!out.ok) alert("The email couldn't be sent. Check the email settings in Netlify.");
  } catch (err) {
    alert(err.message);
  }
  await loadOrders();
});

$("#ord-list").addEventListener("change", async (e) => {
  const sel = e.target.closest(".o-status");
  if (!sel) return;
  const card = sel.closest(".order");
  const no = Number(card.dataset.no);
  const prev = orders.find((o) => o.no === no).status;
  if (sel.value === "cancelled" && !confirm("Cancel this order? Its loaves go back on sale.")) {
    sel.value = prev;
    return;
  }
  try {
    await api("/api/admin/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ week: weekId, no, status: sel.value }) });
    await loadOrders();
  } catch (err) {
    alert(err.message);
    sel.value = prev;
  }
});

/* ── add / edit an order (works any time, even after the deadline) ── */
const oe = $("#ord-edit");
const oeForm = $("#oe-form");
let editing = null; // order being edited, or null when adding

function oeSync() {
  $("#oe-l5").hidden = oeForm.elements.payment.value !== "bank";
}
oeForm.elements.payment.addEventListener("change", oeSync);

function openEditor(o) {
  const week = cfg.weeks.find((w) => w.id === weekId);
  if (!week) return;
  editing = o || null;
  $("#oe-title").textContent = o ? `Edit order ${String(o.no).padStart(3, "0")}` : "Add order";
  $("#oe-status-l").hidden = !!o;
  $("#oe-err").textContent = "";
  oeForm.reset();
  oeForm.elements.name.value = o?.name || "";
  oeForm.elements.email.value = o?.email || "";
  oeForm.elements.payment.value = o?.payment === "bank" ? "bank" : "cash";
  oeForm.elements.transferLast5.value = o?.transferLast5 || "";
  oeForm.elements.note.value = o?.note || "";
  const lines = week.items.map((it) => ({ id: it.id, zh: it.zh, en: it.en, price: it.price }));
  for (const i of o?.items || []) if (!lines.some((l) => l.id === i.id)) lines.push({ id: i.id, zh: i.zh, en: i.en, price: i.price });
  $("#oe-items").innerHTML = lines
    .map((l) => `<div class="oe-row"><span>${esc(l.zh)}<small>${esc(l.en)}${l.price != null ? " · " + money(l.price) : ""}</small></span><input type="number" min="0" max="50" step="1" inputmode="numeric" data-id="${esc(l.id)}" value="${o?.items.find((i) => i.id === l.id)?.qty || 0}" aria-label="Quantity of ${esc(l.en || l.zh)}"></div>`)
    .join("");
  oeSync();
  oe.showModal();
}
$("#ord-add").addEventListener("click", () => openEditor(null));
$("#oe-cancel").addEventListener("click", () => oe.close());
$("#ord-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-edit]");
  if (b) openEditor(orders.find((o) => o.no === Number(b.dataset.edit)));
});
oeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = oeForm.elements;
  const items = [...oeForm.querySelectorAll("#oe-items input")].map((i) => ({ id: i.dataset.id, qty: Math.floor(Number(i.value)) })).filter((i) => i.qty > 0);
  const err = $("#oe-err");
  err.textContent = "";
  if (!f.name.value.trim()) return void (err.textContent = "Please enter a name.");
  if (!items.length) return void (err.textContent = "Add at least one bread.");
  const body = { week: weekId, name: f.name.value, email: f.email.value, payment: f.payment.value, transferLast5: f.transferLast5.value, note: f.note.value, items };
  if (editing) Object.assign(body, { action: "edit", no: editing.no });
  else body.status = f.status.value;
  const btn = $("#oe-save");
  btn.disabled = true;
  try {
    await api("/api/admin/orders", { method: editing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    oe.close();
    await loadOrders();
  } catch (ex) {
    err.textContent = ex.message;
  }
  btn.disabled = false;
});

$("#ord-csv").addEventListener("click", () => {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Order", "Time", "Name", "Email", "Payment", "Items", "Total", "Status", "Note"];
  const lines = orders.map((o) =>
    [o.no, new Date(o.at).toLocaleString("en-US"), o.name, o.email || o.contact || "", o.payment === "cash" ? "In-person cash" : o.payment === "bank" ? "Bank transfer" + (o.transferLast5 ? " (…" + o.transferLast5 + ")" : "") : o.payment || "", o.items.map((i) => `${i.qty}x ${i.zh} ${i.en || ""}`.trim()).join("; "), o.total ?? "", o.status, o.note].map(q).join(",")
  );
  const blob = new Blob(["﻿" + [head.map(q).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `bread-co-orders-${weekId}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ───────────── STATS (read-only) ───────────── */

let stats = null;
const pctTxt = (p) => (p == null ? "–" : `${p}%`);

async function loadStats() {
  try {
    stats = await api("/api/admin/stats");
    renderStats();
  } catch (err) {
    $("#st-list").innerHTML = `<p class="empty err">${esc(err.message)}</p>`;
  }
}
$("#st-refresh").addEventListener("click", loadStats);

function renderStats() {
  const t = stats.totals;
  const big = (n, label) => `<div><p class="label">${label}</p><p class="st-n">${n}</p></div>`;
  $("#st-totals").innerHTML = `<div class="week st-totals">
    ${big(t.orders, "Orders")}${big(t.loaves, "Loaves")}${big(money(t.revenue) || "NT$0", "Revenue")}
    ${big(t.uniqueCustomers, "Customers")}${big(t.repeatCustomers, "Ordered 2+ weeks")}${big(pctTxt(t.repeatRate), "Repeat rate")}</div>`;
  if (!stats.weeks.length) {
    $("#st-list").innerHTML = `<p class="empty">No weeks yet. Add one in the Menu tab.</p>`;
    return;
  }
  const rows = stats.weeks
    .map(
      (w) => `<tr>
      <td class="c-name">${esc(w.week)}${w.delivery ? `<small class="st-sub">${esc(fmt(w.delivery))}</small>` : ""}</td>
      <td>${w.orders}</td>
      <td>${w.loaves}${w.totalStock != null ? ` / ${w.totalStock}` : ""}</td>
      <td>${pctTxt(w.sellThrough)}</td>
      <td>${money(w.revenue) || "NT$0"}</td>
      <td>${w.unpaidOrders ? `${w.unpaidOrders} · ${money(w.unpaidAmount) || "NT$0"}` : "–"}</td>
      <td>${w.newCustomers} / ${w.returningCustomers}</td>
      <td class="st-breads">${w.breads.map((b) => `<div>${esc(b.zh)} <small>${esc(b.en)}</small> <b>${b.sold}${b.stock != null ? ` / ${b.stock}` : ""}</b></div>`).join("")}</td>
    </tr>`
    )
    .join("");
  $("#st-list").innerHTML = `<div class="sheet-wrap"><table class="sheet">
    <thead><tr><th>Week</th><th>Orders</th><th>Loaves / stock</th><th>Sell-through</th><th>Revenue</th><th>Unpaid</th><th>New / returning</th><th>Per bread (sold / stock)</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

$("#st-csv").addEventListener("click", () => {
  if (!stats) return;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Week", "Delivery", "Orders", "Loaves", "Stock", "Sell-through %", "Revenue", "Unpaid orders", "Unpaid NT$", "New customers", "Returning customers", "Per bread"];
  const lines = stats.weeks.map((w) =>
    [w.week, w.delivery, w.orders, w.loaves, w.totalStock, w.sellThrough, w.revenue, w.unpaidOrders, w.unpaidAmount, w.newCustomers, w.returningCustomers, w.breads.map((b) => `${b.en || b.zh} ${b.sold}${b.stock != null ? "/" + b.stock : ""}`).join("; ")].map(q).join(",")
  );
  const blob = new Blob(["\ufeff" + [head.map(q).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bread-co-stats.csv";
  a.click();
  URL.revokeObjectURL(a.href);
});
