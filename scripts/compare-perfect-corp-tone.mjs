#!/usr/bin/env node
/**
 * Test only: Perfect Corp's Skin Tone Analysis on one photo, from this computer (free trial units). Prints the
 * measured colors and its lighting check. The key is read from .env (PERFECT_CORP_API_KEY) and never printed.
 *
 *   node scripts/compare-perfect-corp-tone.mjs <photo>
 */
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";

const API = "https://yce-api-01.makeupar.com";
const photo = process.argv[2];
if (!photo) {
  console.error("Usage: node scripts/compare-perfect-corp-tone.mjs <photo>");
  process.exit(1);
}
const key = readFileSync(".env", "utf8").match(/^PERFECT_CORP_API_KEY\s*=\s*"?([^"\n]+)"?/m)?.[1]?.trim();
if (!key) {
  console.error("No PERFECT_CORP_API_KEY in .env yet.");
  process.exit(1);
}

async function call(path, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body.data ?? body;
}

const bytes = readFileSync(photo);
const type = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" }[extname(photo).toLowerCase()];
const { files } = await call("/s2s/v2.0/file", {
  method: "POST",
  body: JSON.stringify({ files: [{ content_type: type, file_name: basename(photo), file_size: bytes.length }] }),
});
const up = files[0].requests[0];
const put = await fetch(up.url, { method: up.method ?? "PUT", headers: up.headers, body: bytes });
if (!put.ok) throw new Error(`Upload failed: ${put.status}`);

const { task_id } = await call("/s2s/v2.0/task/skin-tone-analysis", {
  method: "POST",
  body: JSON.stringify({ src_file_id: files[0].file_id, face_angle_strictness_level: "medium" }),
});
for (;;) {
  await new Promise((r) => setTimeout(r, 1500));
  const t = await call(`/s2s/v2.0/task/skin-tone-analysis/${encodeURIComponent(task_id)}`);
  if (t.task_status === "running") continue;
  if (t.task_status !== "success") throw new Error(`Perfect Corp said: ${t.error ?? ""} ${t.error_message ?? ""}`.trim());
  console.log(JSON.stringify(t.results, null, 2));
  break;
}
