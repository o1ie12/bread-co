import { wallToEpoch } from "./shared/time.js";

/* ───────────── Config ───────────── */

// Weekly breads (names, prices, stock) come from the admin page (/admin) via /api/weeks.
// If that isn't available (e.g. running locally) the site falls back to data/weeks.json.
// The first week whose order deadline hasn't passed is "this week".

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const textOn = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.55 ? "#2b1b12" : "#f4eee3";
};

// Breads with no uploaded photo get the house photo that matches their name.
const BREAD_PHOTOS = [
  [/鹽可頌/, "salt"], [/抹茶紅豆/, "matcha"], [/南瓜葡萄/, "pumpkin"], [/菠蘿/, "pineapple"],
  [/蔥麵包/, "scallion"], [/巧克力麵包/, "chocolate"], [/黑芝麻.*貝果/, "sesame-bagel"],
];
const breadPhoto = (zh) => {
  const hit = BREAD_PHOTOS.find(([re]) => re.test(zh || ""));
  return hit ? `/images/breads/${hit[1]}.jpg` : "";
};

async function loadMenu() {
  const get = async (url) => {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  let raw = await get("/api/weeks").catch(() => null);
  if (!raw?.weeks?.length) raw = await get("/data/weeks.json").catch(() => ({ weeks: [] }));
  const tz = raw.timezone || "Asia/Taipei";
  const weeks = (raw.weeks || [])
    .map((w) => ({
      id: String(w.id),
      deadline: w.deadline,
      delivery: w.delivery,
      closesAt: wallToEpoch(w.deadline, tz),
      title: esc(w.title || ""),
      pickup: esc(w.pickup || ""),
      featured: Number.isInteger(w.featured) && w.featured > 0 ? w.featured : null,
      page: /^[a-z0-9-]{1,30}$/.test(w.page || "") ? w.page : "",
      announce: w.announce === true,
      items: w.items.map((it) => {
        const tone = /^#[0-9a-f]{6}$/i.test(it.tone) ? it.tone : "#d9a35f";
        const img = /^(\/api\/photo\/[a-z0-9-]+|\/?images\/[\w-]+(\/[\w-]+)*\.(jpg|jpeg|png|webp))$/i.test(it.img || "") ? it.img : "";
        return {
          id: String(it.id),
          zh: esc(it.zh),
          en: esc(it.en),
          tone,
          fg: textOn(tone),
          img: img || breadPhoto(it.zh),
          price: Number.isFinite(it.price) ? it.price : null,
          stock: Number.isFinite(it.stock) ? it.stock : null,
          was: Number.isFinite(it.was) && Number.isFinite(it.price) && it.was > it.price ? it.was : null,
          desc: esc(it.desc || ""),
          badge: esc(it.badge || ""),
        };
      }),
    }))
    .sort((a, b) => a.closesAt - b.closesAt);
  return { tz, weeks, paymentNote: String(raw.paymentNote || "") };
}

const { weeks: ALL_WEEKS, paymentNote } = await loadMenu();

// A week with a "page" (e.g. christmas) lives at its own URL (/christmas); the home page shows the weekly menu.
// ?page=christmas does the same, for local previews.
// The separate Christmas site sets <html data-page="christmas"> so its home page is that week.
const PAGE = (document.documentElement.dataset.page || new URLSearchParams(location.search).get("page") || location.pathname.replace(/^\/+|\/+$/g, "").replace(/\.html$/, "").replace(/^index$/, "")).toLowerCase();
const WEEKS = ALL_WEEKS.filter((w) => w.page === PAGE);

// ?now=2026-11-05 previews the site as of another date
const nowParam = new URLSearchParams(location.search).get("now");
const t0 = nowParam ? new Date(nowParam + "T09:00:00").getTime() : Date.now();
const loadedAt = Date.now();
const nowMs = () => t0 + (Date.now() - loadedAt);

const idx = WEEKS.findIndex((w) => w.closesAt > nowMs());
const cur = WEEKS[idx];
// open pages for special weeks (shown as a link on the home page)
// (only when the week is marked "announce" in admin)
const SPECIAL = PAGE ? null : ALL_WEEKS.find((w) => w.page && w.announce && w.closesAt > nowMs());

/* ───────────── Formatting ───────────── */

const ymd = (s) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
const wk = (s) => ymd(s).toLocaleDateString("en-US", { weekday: "short" });
const md = (s) => `${ymd(s).getMonth() + 1}/${ymd(s).getDate()}`;
const day = (s) => `${wk(s)} ${md(s)}`;
const money = (n) => `NT$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const hour12 = (s) => {
  const [h, m] = s.split("T")[1].split(":").map(Number);
  return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h >= 12 ? "PM" : "AM"}`;
};

function remaining() {
  const ms = cur.closesAt - nowMs();
  if (ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
}


/* ───────────── Order page ───────────── */

const cart = {}; // bread id -> quantity
let sold = {}; // bread id -> already taken (from the server)
let closed = !cur;

const left = (it) => (it.stock == null ? Infinity : Math.max(0, it.stock - (sold[it.id] || 0)));
const qtyOf = (it) => cart[it.id] || 0;
const count = () => Object.values(cart).reduce((a, b) => a + b, 0);
const priceable = () => cur.items.filter((it) => qtyOf(it)).every((it) => it.price != null);
const total = () => cur.items.reduce((s, it) => s + (it.price || 0) * qtyOf(it), 0);

const layerFor = (it) =>
  it.img
    ? `<img src="${it.img}" alt="${it.zh}">`
    : `<span class="ph" style="background:linear-gradient(160deg, color-mix(in srgb, ${it.tone} 82%, #fff), ${it.tone})"></span>`;

const cardHTML = (it, i) => `
      <li class="card" data-id="${esc(it.id)}">
        <button class="c-arch" type="button" aria-label="Add ${it.en || it.zh}">
          ${layerFor(it)}
          ${it.badge ? `<span class="c-badge">${it.badge}</span>` : ""}
          <span class="c-no">${String(i + 1).padStart(2, "0")}</span>
          <span class="c-sold"><b>售完</b><em>Sold out</em></span>
        </button>
        <div class="c-body">
          <div class="c-head">
            <div><h3>${it.zh}</h3><p>${it.en}</p></div>
            ${it.price != null ? `<span class="c-price">${it.was ? `<s>${money(it.was)}</s>` : ""}${money(it.price)}</span>` : ""}
          </div>
          ${it.badge ? `<p class="c-badge-m">${it.badge}</p>` : ""}
          ${it.desc ? `<p class="c-desc">${it.desc}</p>` : ""}
          ${it.was ? `<p class="c-save">省 ${money(it.was - it.price)} · Save ${money(it.was - it.price)}</p>` : ""}`;

function buildCards() {
  const split = cur.featured && cur.featured < cur.items.length ? cur.featured : cur.items.length;
  const html = (list, from) => list.map((it, i) => cardHTML(it, from + i) + cardTail(it)).join("");
  $("#cards").innerHTML = html(cur.items.slice(0, split), 0);
  const extra = $("#cards-more");
  extra.hidden = split === cur.items.length;
  if (!extra.hidden) $("#cards-more-list").innerHTML = html(cur.items.slice(split), split);
}

const cardTail = (it) => `
          ${it.stock != null ? `<div class="c-stock"><span class="dots" aria-hidden="true">${"<i></i>".repeat(Math.min(it.stock, 24))}</span><em class="left"></em></div>` : `<div class="c-stock"><em class="left">Made to order · 現做</em></div>`}
          <div class="stepper">
            <button type="button" class="sm" aria-label="Remove one ${it.en || it.zh}">−</button>
            <output>0</output>
            <button type="button" class="sp" aria-label="Add one ${it.en || it.zh}">+</button>
          </div>
        </div>
      </li>`;

function paint() {
  cur.items.forEach((it) => {
    const el = $(`.card[data-id="${CSS.escape(it.id)}"]`);
    if (!el) return;
    const l = left(it);
    const q = qtyOf(it);
    const out = l === 0;
    el.classList.toggle("soldout", out);
    el.classList.toggle("picked", q > 0);
    el.querySelector("output").textContent = q;
    el.querySelector(".sm").disabled = q === 0 || closed;
    el.querySelector(".sp").disabled = out || q >= l || closed;
    el.querySelector(".c-arch").disabled = out || closed;
    if (it.stock != null) {
      const text = out ? "Sold out · 售完" : l === 1 ? "Last one · 最後一個" : `${l} left · 剩 ${l}`;
      el.querySelector(".left").textContent = text;
      const dots = el.querySelectorAll(".dots i");
      const takenFromEnd = Math.min(sold[it.id] || 0, dots.length);
      dots.forEach((d, n) => {
        const remainingIdx = dots.length - takenFromEnd; // first N dots are still available
        d.className = n >= remainingIdx ? "t" : n < q ? "m" : "";
      });
    }
  });

  const n = count();
  const bar = $("#cartbar");
  bar.hidden = n === 0 || closed;
  $("#cb-count").textContent = `${n} ${n === 1 ? "item" : "items"} · ${n} 件`;
  $("#cb-total").textContent = n && priceable() ? money(total()) : "";
  document.body.classList.toggle("has-cart", n > 0 && !closed);
}

function clampCart() {
  cur.items.forEach((it) => {
    const l = left(it);
    if (qtyOf(it) > l) {
      if (l === 0) delete cart[it.id];
      else cart[it.id] = l;
    }
  });
}

function setClosed() {
  closed = true;
  const note = $("#closed-note");
  note.hidden = false;
  note.textContent = "Orders for this week are closed. 本週訂單已截止，下週見！";
  $("#nav-count").textContent = "Orders closed";
  if ($("#sheet").open) closeSheet();
  paint();
}

if (SPECIAL) {
  const a = $("#special-link");
  a.href = `/${SPECIAL.page}`;
  a.innerHTML = `${SPECIAL.title || "Special order"} 預購中 · Pre-orders open <span aria-hidden="true">→</span>`;
  a.hidden = false;
}
// Pop-up ad on the home page: once a day per visitor while the special page is open
if (SPECIAL) {
  const KEY_P = `promo-seen-${SPECIAL.id}`;
  let seen = 0;
  try { seen = Number(localStorage.getItem(KEY_P)) || 0; } catch {}
  if (Date.now() - seen > 20 * 3600 * 1000 || new URLSearchParams(location.search).has("promo")) {
    const promo = $("#promo");
    const pic = SPECIAL.items.find((it) => it.img);
    if (pic) { $("#promo-img").src = pic.img; $("#promo-arch").hidden = false; }
    $("#promo-title").innerHTML = SPECIAL.title || "Pre-orders open";
    const names = SPECIAL.items.slice(0, SPECIAL.featured || 3).map((it) => it.zh).join("、");
    $("#promo-text").innerHTML = `${names}，現正預購。<br>${SPECIAL.pickup || day(SPECIAL.delivery)}<br>預購截止 ${day(SPECIAL.deadline)} ${hour12(SPECIAL.deadline)}`;
    $("#promo-go").href = `/${SPECIAL.page}`;
    const done = () => { try { localStorage.setItem(KEY_P, String(Date.now())); } catch {} };
    const shut = () => { done(); promo.close(); };
    $("#promo-x").addEventListener("click", shut);
    $("#promo-later").addEventListener("click", shut);
    $("#promo-go").addEventListener("click", done);
    promo.addEventListener("click", (e) => { if (e.target === promo) shut(); });
    promo.addEventListener("cancel", done);
    setTimeout(() => { if (!document.querySelector("dialog[open]")) promo.showModal(); }, 700);
  }
}

if (PAGE && cur?.title) document.title = `${cur.title.replace(/&amp;/g, "&")} · Bread Co.`;

if (cur) {
  buildCards();
  if (cur.title) $("#shop-label").textContent = cur.title;
  $("#shop-meta").innerHTML = `
    <div><dt>訂單截止 · Order by</dt><dd>${day(cur.deadline)}, ${hour12(cur.deadline)}</dd><em id="m-count"></em></div>
    ${cur.pickup
      ? `<div><dt>取貨 · Pick up</dt><dd>${cur.pickup}</dd></div>`
      : `<div><dt>早上送貨 · Delivered</dt><dd>${day(cur.delivery)} morning</dd></div>`}`;

  const tick = () => {
    const r = remaining();
    if (r == null) return closed || setClosed();
    $("#m-count").textContent = `${r} left`;
    $("#nav-count").textContent = `Orders close in ${r}`;
  };
  tick();
  setInterval(tick, 30000);

  const onCardClick = (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    const it = cur.items.find((x) => x.id === card.dataset.id);
    const add = e.target.closest(".sp, .c-arch");
    const sub = e.target.closest(".sm");
    if (add && !add.disabled && qtyOf(it) < left(it)) cart[it.id] = qtyOf(it) + 1;
    else if (sub && !sub.disabled) {
      cart[it.id] = qtyOf(it) - 1;
      if (!cart[it.id]) delete cart[it.id];
    } else return;
    paint();
  };
  $("#cards").addEventListener("click", onCardClick);
  $("#cards-more-list").addEventListener("click", onCardClick);

  // live stock: fetch now, then every 20s while the tab is visible
  const refreshStock = async () => {
    if (closed || document.hidden) return;
    try {
      const r = await fetch(`/api/stock?week=${encodeURIComponent(cur.id)}`, { cache: "no-store" });
      if (!r.ok) return;
      sold = (await r.json()).sold || {};
      clampCart();
      paint();
    } catch {}
  };
  paint();
  refreshStock();
  setInterval(refreshStock, 20000);
  document.addEventListener("visibilitychange", refreshStock);
} else {
  $("#cards").hidden = true;
  $("#cards-more").hidden = true;
  $("#shop-meta").hidden = true;
  const note = $("#closed-note");
  note.hidden = false;
  note.textContent = PAGE && WEEKS.length ? "This pre-order is closed. 預購已截止，謝謝！" : PAGE ? "Pre-orders open soon. 預購即將開放！" : "New breads are coming soon. 新麵包準備中，敬請期待！";
  $("#nav-count").textContent = "Orders closed";
  closed = true;
}

/* ───────────── Checkout drawer ───────────── */

const sheet = $("#sheet");
const form = $("#order-form");
let lenis;

const KEY = "bread-co-customer";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
})();

const lineHTML = (it, q) =>
  `<li><span class="l-q">${q}×</span><span class="l-n">${it.zh}<small>${it.en}</small></span><span class="l-p">${it.price != null ? money(it.price * q) : ""}</span></li>`;

function openSheet() {
  if (!count() || closed) return;
  $("#sheet-form").hidden = false;
  $("#sheet-done").hidden = true;
  $("#form-err").textContent = "";
  $("#lines").innerHTML = cur.items.filter(qtyOf).map((it) => lineHTML(it, qtyOf(it))).join("");
  $("#total").textContent = priceable() ? money(total()) : "—";
  for (const k of ["name", "email"]) if (saved[k] && !form.elements[k].value) form.elements[k].value = saved[k];
  const pn = $("#pay-note");
  pn.hidden = !paymentNote;
  pn.textContent = paymentNote;
  $("#place").disabled = false;
  $("#place").textContent = "Place order";
  if (!sheet.open) sheet.showModal();
  lenis?.stop();
}
function closeSheet() {
  if (sheet.open) sheet.close();
  lenis?.start();
}
sheet.addEventListener("close", () => lenis?.start());
sheet.addEventListener("click", (e) => {
  if (e.target === sheet) closeSheet(); // click on the backdrop
});
$("#sheet-x").addEventListener("click", closeSheet);
$("#done-close").addEventListener("click", closeSheet);
$("#cb-go").addEventListener("click", openSheet);
$("#nav-order").addEventListener("click", () => {
  if (count() && !closed) openSheet();
  else lenis ? lenis.scrollTo("#order") : $("#order").scrollIntoView({ behavior: "smooth" });
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#form-err");
  err.textContent = "";
  const data = Object.fromEntries(new FormData(form));
  if (!data.name.trim()) {
    err.textContent = "Please enter your name. 請填寫姓名。";
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email.trim())) {
    err.textContent = "Please enter a valid email. 請填寫正確的電子郵件。";
    return;
  }
  if (data.payment !== "cash" && data.payment !== "bank") {
    err.textContent = "Please choose a payment method. 請選擇付款方式。";
    return;
  }
  if (data.payment === "bank" && !bankOk) {
    $("#bank-total").textContent = count() && priceable() ? money(total()) : "—";
    $("#bank-err").textContent = "";
    const qr = bank.querySelector(".bank-qr");
    if (!qr.src) qr.src = qr.dataset.src;
    if (!bank.open) bank.showModal();
    syncBank();
    return;
  }
  bankOk = false;
  const btn = $("#place");
  btn.disabled = true;
  btn.textContent = "Placing order…";
  try {
    const res = await fetch("/api/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        week: cur.id,
        items: Object.entries(cart).map(([id, qty]) => ({ id, qty })),
        name: data.name, email: data.email.trim(), payment: data.payment, transferLast5: data.payment === "bank" ? last5.value : undefined, note: data.note, hp: data.hp,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) return showDone(out, data);
    if (out.sold) sold = out.sold;
    if (res.status === 410) setClosed();
    clampCart();
    paint();
    // keep the drawer open so they can adjust; refresh its lines
    $("#lines").innerHTML = cur.items.filter(qtyOf).map((it) => lineHTML(it, qtyOf(it))).join("");
    $("#total").textContent = count() && priceable() ? money(total()) : "—";
    err.textContent = out.error || "Something went wrong. Please try again.";
    if (!count()) closeSheet();
  } catch {
    err.textContent = "Couldn't reach the server. Please check your connection and try again.";
  }
  btn.disabled = false;
  btn.textContent = "Place order";
});

// Bank-transfer popup: confirming it places the order
const bank = $("#bank");
let bankOk = false;
const last5 = $("#bank-last5");
const syncBank = () => {
  last5.value = last5.value.replace(/\D/g, "").slice(0, 5);
  $("#bank-go").disabled = last5.value.length !== 5;
};
last5.addEventListener("input", syncBank);
$("#bank-go").addEventListener("click", () => {
  if (last5.value.length !== 5) return;
  bankOk = true;
  bank.close();
  form.requestSubmit();
});
$("#bank-copy").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("#bank-acct").textContent);
    e.target.textContent = "Copied";
    setTimeout(() => (e.target.textContent = "Copy"), 1500);
  } catch {}
});
$("#bank-back").addEventListener("click", () => bank.close());
$("#bank-x").addEventListener("click", () => bank.close());
bank.addEventListener("click", (e) => {
  if (e.target === bank) bank.close();
});

function showDone(out, data) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name: data.name, email: data.email.trim() }));
  } catch {}
  const items = cur.items.filter(qtyOf);
  $("#done-name").textContent = data.name.trim() ? `, ${data.name.trim().split(/\s+/)[0]}` : "";
  $("#done-no").textContent = out.no ? `#${String(out.no).padStart(3, "0")}` : "";
  $("#done-lines").innerHTML = items.map((it) => lineHTML(it, qtyOf(it))).join("");
  $("#done-total").textContent = out.total != null ? money(out.total) : "—";
  const mail = $("#done-mail");
  mail.textContent = out.emailed
    ? `A confirmation email is on its way to ${data.email.trim()}.`
    : `We have your order and will be in touch at ${data.email.trim()}.`;
  $("#done-when").innerHTML = cur.pickup || `${day(cur.delivery)} morning`;
  $("#done-verb").textContent = cur.pickup ? "Pick up 取貨:" : "Delivered";
  $("#done-method").textContent = data.payment === "bank" ? "Bank transfer · 銀行轉帳" : "In-person cash · 當面現金";
  const dp = $("#done-pay");
  dp.hidden = !paymentNote;
  dp.textContent = paymentNote;
  if (out.sold) sold = out.sold;
  for (const k of Object.keys(cart)) delete cart[k];
  form.elements.note.value = "";
  paint();
  $("#sheet-form").hidden = true;
  $("#sheet-done").hidden = false;
  sheet.querySelector(".sheet-in").scrollTop = 0;
}

/* ───────────── Wordmark, nav theme, reveals ───────────── */

// Scale the footer wordmark so it spans edge to edge
function fit(el) {
  const span = el.firstElementChild;
  el.style.fontSize = "100px";
  const w = span.getBoundingClientRect().width;
  el.style.fontSize = `${(100 * el.clientWidth) / w}px`;
}
const foot = $("#foot-mark");
fit(foot);
addEventListener("resize", () => fit(foot));
document.fonts?.ready.then(() => fit(foot));

// Hero wordmark rises letter by letter
const mark = $("#mark");
mark.firstElementChild.innerHTML = [...mark.textContent.trim()]
  .map((c, i) => `<span class="ch" style="--i:${i}">${c === " " ? "&nbsp;" : c}</span>`)
  .join("");
document.fonts?.ready.then(() => requestAnimationFrame(() => mark.classList.add("in")));
setTimeout(() => mark.classList.add("in"), 2000); // never leave it hidden

// Nav colour follows the section under it
const nav = $("#nav");
const themes = [...document.querySelectorAll("[data-theme]")].filter((s) => !s.hidden && s !== nav);
function navTheme() {
  const y = 28;
  const s = themes.find((t) => {
    const r = t.getBoundingClientRect();
    return r.top <= y && r.bottom > y;
  });
  if (s) nav.dataset.theme = s.dataset.theme;
}
addEventListener("scroll", navTheme, { passive: true });
navTheme();

// Reveal on scroll
const io = new IntersectionObserver(
  (en) =>
    en.forEach((x) => {
      if (x.isIntersecting) {
        x.target.classList.add("in");
        io.unobserve(x.target);
      }
    }),
  { threshold: 0.12 }
);
document.querySelectorAll(".rv").forEach((el, i) => {
  el.style.transitionDelay = `${(i % 3) * 90}ms`;
  io.observe(el);
});

$("#year").textContent = new Date().getFullYear();

/* ───────────── Smooth scroll (Lenis) ───────────── */

if (window.Lenis && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  lenis = new Lenis({ duration: 1.15, anchors: true });
  const raf = (t) => {
    lenis.raf(t);
    requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
}
