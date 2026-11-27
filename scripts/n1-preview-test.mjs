#!/usr/bin/env node
/**
 * N1 test only (nothing in the app uses this): the same makeup and hair edits on one consented photo, made by
 * Perfect Corp (YouCam API, free trial units) and by FLUX Kontext Pro (BFL, about $0.04 a picture), saved side by
 * side for a realism and face-preservation check. Keys are read from .env and never printed.
 *
 *   node scripts/n1-preview-test.mjs <photo.jpg> <out dir> [only-id ...]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, join } from "node:path";

const [photo, outDir, ...only] = process.argv.slice(2);
if (!photo || !outDir) {
  console.error("Usage: node scripts/n1-preview-test.mjs <photo.jpg> <out dir> [only-id ...]");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const env = readFileSync(".env", "utf8");
const keyOf = (name) => env.match(new RegExp(`^${name}\\s*=\\s*"?([^"\\n]+)"?`, "m"))?.[1]?.trim();
const PC_KEY = keyOf("PERFECT_CORP_API_KEY");
const BFL_KEY = keyOf("BFL_API_KEY");
if (!PC_KEY || !BFL_KEY) throw new Error("Missing PERFECT_CORP_API_KEY or BFL_API_KEY in .env");

const PC = "https://yce-api-01.makeupar.com";
const BFL = (keyOf("BFL_BASE_URL") ?? "https://api.bfl.ai").replace(/\/$/, "");
const KEEP =
  " Keep her face, facial features, face shape, skin tone and texture, expression, eyes, clothing, pose, background and lighting exactly the same; change nothing else. Photorealistic.";

/** Each edit: one Perfect Corp task and one FLUX Kontext prompt. */
const EDITS = [
  {
    id: "makeup-everyday",
    pc: {
      path: "/s2s/v2.0/task/makeup-vto",
      body: {
        effects: [
          { category: "lip_color", shape: { name: "original" }, style: { type: "full" }, palettes: [{ color: "#B5707A", texture: "satin", colorIntensity: 55 }] },
          { category: "blush", pattern: { name: "1color1" }, palettes: [{ color: "#D99A9A", texture: "matte", colorIntensity: 40 }] },
          { category: "eye_shadow", pattern: { name: "1color1" }, palettes: [{ color: "#9C8573", texture: "matte", colorIntensity: 45 }] },
        ],
      },
    },
    flux: "Apply soft everyday makeup: a muted rosewood satin lipstick (#B5707A), a light soft-rose blush on the apples of the cheeks, and a soft taupe matte eyeshadow on the lids.",
  },
  {
    id: "makeup-evening",
    pc: {
      path: "/s2s/v2.0/task/makeup-vto",
      body: {
        effects: [
          { category: "lip_color", shape: { name: "original" }, style: { type: "full" }, palettes: [{ color: "#8E3A59", texture: "matte", colorIntensity: 75 }] },
          { category: "blush", pattern: { name: "1color1" }, palettes: [{ color: "#C77D8E", texture: "satin", glowStrength: 40, colorIntensity: 50 }] },
          {
            category: "eye_shadow",
            pattern: { name: "2colors1" },
            palettes: [
              { color: "#6A4A5A", texture: "shimmer", shimmerColor: "#D8C3D0", shimmerIntensity: 40, colorIntensity: 60 },
              { color: "#9C8573", texture: "matte", colorIntensity: 50 },
            ],
          },
        ],
      },
    },
    flux: "Apply evening makeup: a matte berry lipstick (#8E3A59), a satin mauve-pink blush on the cheeks, and a smoky plum shimmer eyeshadow blended with soft taupe.",
  },
  {
    id: "hair-cool-brown",
    pc: { path: "/s2s/v2.0/task/hair-color", body: { pattern: { name: "full" }, palettes: [{ color: "#5C4436", color_intensity: 70, shine_intensity: 40 }] } },
    flux: "Change only her hair color to a natural cool mocha brown (#5C4436), evenly from root to tip, keeping the haircut, length, strands and shine.",
  },
  {
    id: "hair-black-cherry",
    pc: { path: "/s2s/v2.0/task/hair-color", body: { pattern: { name: "full" }, palettes: [{ color: "#4A1F2A", color_intensity: 80, shine_intensity: 40 }] } },
    flux: "Change only her hair color to a deep black cherry burgundy (#4A1F2A), evenly from root to tip, keeping the haircut, length, strands and shine.",
  },
  {
    id: "hair-bangs",
    pc: { path: "/s2s/v2.0/task/hair-bang", body: { template_id: "female_split_bangs" } },
    flux: "Give her soft curtain bangs parted in the middle, framing her face, in her own hair color; keep the rest of her hair as it is.",
  },
  {
    id: "hair-bob",
    pc: { path: "/s2s/v2.0/task/hair-style", body: { template_id: "female_modern_mid_part_bob" } },
    flux: "Change her hairstyle to a modern chin-length bob with a middle part, in her own dark brown hair color.",
  },
  {
    id: "hair-long-wavy",
    pc: { path: "/s2s/v2.0/task/hair-style", body: { template_id: "female_long_wavy" } },
    flux: "Change her hairstyle to long, soft, loose waves, in her own dark brown hair color.",
  },
  // Fix-up round (Perfect Corp only): skin smoothing off, stronger makeup, darker and less pink hair shades.
  {
    id: "makeup-everyday-v2",
    pc: {
      path: "/s2s/v2.0/task/makeup-vto",
      body: {
        effects: [
          { category: "skin_smooth", skinSmoothStrength: 0, skinSmoothColorIntensity: 0 },
          { category: "lip_color", shape: { name: "original" }, style: { type: "full" }, palettes: [{ color: "#B5707A", texture: "satin", colorIntensity: 75 }] },
          { category: "blush", pattern: { name: "1color1" }, palettes: [{ color: "#D99A9A", texture: "matte", colorIntensity: 55 }] },
          { category: "eye_shadow", pattern: { name: "1color1" }, palettes: [{ color: "#9C8573", texture: "matte", colorIntensity: 65 }] },
        ],
      },
    },
  },
  {
    id: "makeup-evening-v2",
    pc: {
      path: "/s2s/v2.0/task/makeup-vto",
      body: {
        effects: [
          { category: "skin_smooth", skinSmoothStrength: 0, skinSmoothColorIntensity: 0 },
          { category: "lip_color", shape: { name: "original" }, style: { type: "full" }, palettes: [{ color: "#8E3A59", texture: "matte", colorIntensity: 85 }] },
          { category: "blush", pattern: { name: "1color1" }, palettes: [{ color: "#C77D8E", texture: "satin", glowStrength: 40, colorIntensity: 60 }] },
          {
            category: "eye_shadow",
            pattern: { name: "2colors1" },
            palettes: [
              { color: "#6A4A5A", texture: "shimmer", shimmerColor: "#D8C3D0", shimmerIntensity: 40, colorIntensity: 80 },
              { color: "#9C8573", texture: "matte", colorIntensity: 70 },
            ],
          },
        ],
      },
    },
  },
  { id: "hair-cool-brown-v2", pc: { path: "/s2s/v2.0/task/hair-color", body: { pattern: { name: "full" }, palettes: [{ color: "#3F3431", color_intensity: 55, shine_intensity: 30 }] } } },
  { id: "hair-black-cherry-v2", pc: { path: "/s2s/v2.0/task/hair-color", body: { pattern: { name: "full" }, palettes: [{ color: "#35141D", color_intensity: 60, shine_intensity: 30 }] } } },
].filter((e) => !only.length || only.includes(e.id));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pcCall(path, init = {}) {
  const res = await fetch(PC + path, { ...init, headers: { Authorization: `Bearer ${PC_KEY}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  return body.data ?? body;
}

async function pcUpload(path) {
  const bytes = readFileSync(path);
  const data = await pcCall("/s2s/v2.0/file", {
    method: "POST",
    body: JSON.stringify({ files: [{ content_type: "image/jpeg", file_name: basename(path), file_size: bytes.length }] }),
  });
  const file = data.files[0];
  const req = file.requests[0];
  const put = await fetch(req.url, { method: req.method ?? "PUT", headers: req.headers, body: bytes });
  if (!put.ok) throw new Error(`Upload failed: ${put.status}`);
  return file.file_id;
}

async function runPc(edit, fileId) {
  const { task_id } = await pcCall(edit.pc.path, { method: "POST", body: JSON.stringify({ src_file_id: fileId, ...edit.pc.body }) });
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    const t = await pcCall(`${edit.pc.path}/${encodeURIComponent(task_id)}`);
    if (t.task_status === "running") continue;
    if (t.task_status !== "success") throw new Error(`${t.error ?? ""} ${t.error_message ?? ""}`.trim());
    return Buffer.from(await (await fetch(t.results.url)).arrayBuffer());
  }
  throw new Error("timed out");
}

async function runFlux(edit, b64) {
  const res = await fetch(`${BFL}/v1/flux-kontext-pro`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "x-key": BFL_KEY },
    body: JSON.stringify({ prompt: edit.flux + KEEP, input_image: b64, output_format: "jpeg", safety_tolerance: 2 }),
  });
  const sub = await res.json().catch(() => ({}));
  if (!res.ok || !sub.id) throw new Error(`submit ${res.status} ${JSON.stringify(sub).slice(0, 200)}`);
  const poll = sub.polling_url ?? `${BFL}/v1/get_result?id=${encodeURIComponent(sub.id)}`;
  for (let i = 0; i < 120; i++) {
    await sleep(1500);
    const d = await (await fetch(poll, { headers: { accept: "application/json", "x-key": BFL_KEY } })).json().catch(() => ({}));
    if (d.status === "Ready" && d.result?.sample) return Buffer.from(await (await fetch(d.result.sample)).arrayBuffer());
    if (["Error", "Request Moderated", "Content Moderated", "Task not found"].includes(d.status)) throw new Error(d.status);
  }
  throw new Error("timed out");
}

const b64 = readFileSync(photo).toString("base64");
const fileId = await pcUpload(photo);
for (const edit of EDITS) {
  for (const [who, run] of [
    ["perfect", () => runPc(edit, fileId)],
    ["flux", () => runFlux(edit, b64)],
  ]) {
    if (who === "flux" && !edit.flux) continue;
    const out = join(outDir, `${edit.id}-${who}.jpg`);
    if (existsSync(out)) {
      console.log(`${edit.id} ${who}: already made`);
      continue;
    }
    const t = Date.now();
    try {
      writeFileSync(out, await run());
      console.log(`${edit.id} ${who}: ok in ${Math.round((Date.now() - t) / 1000)}s`);
    } catch (e) {
      console.log(`${edit.id} ${who}: FAILED ${e.message}`);
    }
  }
}
const credit = await pcCall("/s2s/v1.0/client/credit").catch(() => null);
console.log("Perfect Corp units left:", JSON.stringify(credit?.results?.map((x) => x.amount) ?? credit));
