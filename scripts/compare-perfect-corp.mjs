#!/usr/bin/env node
/**
 * Side-by-side test: one Perfect Corp (YouCam "AI Clothes V4") try-on, run from this computer only.
 * Nothing in the app uses it. Uses the free trial units in your Perfect Corp account (2 units per picture).
 *
 *   node scripts/compare-perfect-corp.mjs <person photo> <garment photo> <category> [result.jpg]
 *
 * category: upper_body | lower_body | full_body | outer | shoes | auto
 * The key is read from .env (PERFECT_CORP_API_KEY) and never printed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";

const API = "https://yce-api-01.makeupar.com";
const CATEGORIES = ["upper_body", "lower_body", "full_body", "outer", "shoes", "auto"];

const [person, garment, category, out = "brand/compare/perfect-corp-result.jpg"] = process.argv.slice(2);
if (!person || !garment || !CATEGORIES.includes(category)) {
  console.error(`Usage: node scripts/compare-perfect-corp.mjs <person photo> <garment photo> <${CATEGORIES.join("|")}> [result.jpg]`);
  process.exit(1);
}

const env = readFileSync(".env", "utf8");
const key = env.match(/^PERFECT_CORP_API_KEY\s*=\s*"?([^"\n]+)"?/m)?.[1]?.trim();
if (!key) {
  console.error("No PERFECT_CORP_API_KEY in .env yet.");
  process.exit(1);
}
const auth = { Authorization: `Bearer ${key}` };

async function call(path, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { ...auth, "content-type": "application/json", ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body.data ?? body;
}

const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

async function upload(path) {
  const bytes = readFileSync(path);
  const type = TYPES[extname(path).toLowerCase()];
  if (!type) throw new Error(`${path}: use a .jpg or .png`);
  if (bytes.length > 10 * 1024 * 1024) throw new Error(`${path}: over 10 MB`);
  const data = await call("/s2s/v2.0/file", {
    method: "POST",
    body: JSON.stringify({ files: [{ content_type: type, file_name: basename(path), file_size: bytes.length }] }),
  });
  const file = data.files[0];
  const req = file.requests[0];
  const put = await fetch(req.url, { method: req.method ?? "PUT", headers: req.headers, body: bytes });
  if (!put.ok) throw new Error(`Uploading ${path} failed: ${put.status}`);
  return file.file_id;
}

const started = Date.now();
const [srcId, refId] = await Promise.all([upload(person), upload(garment)]);
const { task_id } = await call("/s2s/v2.0/task/cloth-v4", {
  method: "POST",
  body: JSON.stringify({ src_file_id: srcId, ref_file_id: refId, garment_category: category, change_shoes: false }),
});
console.log("Started. Waiting for the picture…");

for (;;) {
  await new Promise((r) => setTimeout(r, 2000));
  const t = await call(`/s2s/v2.0/task/cloth-v4/${encodeURIComponent(task_id)}`);
  if (t.task_status === "running") continue;
  if (t.task_status !== "success") throw new Error(`Perfect Corp said: ${t.error ?? ""} ${t.error_message ?? ""}`.trim());
  const img = await fetch(t.results.url);
  writeFileSync(out, Buffer.from(await img.arrayBuffer()));
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s → ${out}`);
  break;
}
