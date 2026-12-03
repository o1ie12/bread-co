// Builds the Christmas-only site into dist/ from the main page files in the repo root.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PAGE = process.env.SPECIAL_PAGE || "christmas";
const SITE = (process.env.URL || "").replace(/\/$/, "");
const root = fileURLToPath(new URL("../", import.meta.url));
const out = fileURLToPath(new URL("./dist/", import.meta.url));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ["script.js", "styles.css", "xmas.css", "favicon.svg", "favicon.ico", "apple-touch-icon.png"]) cpSync(root + f, out + f);
for (const d of ["shared", "vendor", "assets", "images", "data"]) cpSync(root + d, out + d, { recursive: true });

let html = readFileSync(root + "index.html", "utf8")
  .replace('<html lang="en">', `<html lang="en" data-page="${PAGE}">`)
  .replace(/<title>[^<]*<\/title>/, "<title>聖誕市集預購 · Bread Co.</title>")
  .replace(/(<meta property="og:title" content=")[^"]*/, "$1聖誕市集預購 · Bread Co.")
  .replace(/(<meta name="description" content=")[^"]*/, "$1聖誕甜點禮包、班級派對包和單品預購，12/16 Morrison Academy 聖誕市集取貨。")
  .replace(/(<meta property="og:description" content=")[^"]*/, "$1聖誕甜點禮包、班級派對包和單品預購，12/16 Morrison Academy 聖誕市集取貨。")
  .replaceAll("https://bread-co.netlify.app", SITE)
  .replace("Baked to order · Delivered weekly", "Baked to order · Christmas market 12/16");
writeFileSync(out + "index.html", html);
writeFileSync(out + "404.html", '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/"><a href="/">聖誕市集預購</a>');
console.log(`Built the ${PAGE} site into dist/ (${SITE || "no URL set"})`);
