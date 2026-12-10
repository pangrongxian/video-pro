#!/usr/bin/env node
/**
 * Fast Hybrid Renderer for 《认知成长进化论》:
 *   1. Renders pixel-accurate UI sprites (brand chrome, vignette, opening hook, closing card,
 *      stat/chapter overlays, hero subtitles, and bottom highlighted captions) ONCE in Headless
 *      Chrome via raw CDP (Node 24 built-in WebSocket + fetch, zero extra npm deps).
 *   2. Renders smooth supersampled Ken Burns scene clips in parallel with disk caching.
 *   3. Composites transitions, overlays, bottom captions, progress bar, and mixed audio
 *      in frame-aligned segments using FFmpeg + VideoToolbox (h264_videotoolbox / libx264 fallback).
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const FONT_CDN =
  "https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@500;700;900&display=swap";
const FONT_FAMILY = '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2);
    if (k === "no-gpu" || k === "no-cache") {
      args[k] = true;
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      args[k] = argv[++i];
    } else {
      args[k] = true;
    }
  }
  return args;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHighlightedChunk(text, highlights = [], hlClass = "hl") {
  const valid = highlights.filter((h) => h && text.includes(h));
  if (valid.length === 0) return escapeHtml(text);
  const sorted = [...valid].sort((a, b) => b.length - a.length);
  const patterns = sorted.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${patterns.join("|")})`, "g");
  return text
    .split(regex)
    .filter((p) => p.length > 0)
    .map((part) =>
      sorted.includes(part)
        ? `<span class="${hlClass}">${escapeHtml(part)}</span>`
        : `<span>${escapeHtml(part)}</span>`
    )
    .join("");
}

function findBinary(candidates) {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function findFfmpeg() {
  const fromPath = spawnSync("which", ["ffmpeg"], { encoding: "utf8" }).stdout?.trim();
  const bin = findBinary([
    fromPath,
    "/Users/rongxianpang/Desktop/video-project/bin/ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
  ]);
  if (!bin) throw new Error("ffmpeg binary not found");
  return bin;
}

function hasVideoToolbox(ffmpegBin) {
  const res = spawnSync(ffmpegBin, ["-hide_banner", "-encoders"], { encoding: "utf8" });
  return /\bh264_videotoolbox\b/.test(res.stdout || "");
}

function findChrome() {
  const envChrome = process.env.HYPERFRAMES_BROWSER_PATH;
  const hfCacheDir = path.join(os.homedir(), "Library/Caches/hyperframes");
  const candidates = [
    envChrome,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ];
  if (fs.existsSync(hfCacheDir)) {
    // Fallback lookup in hyperframes cache if system Chrome missing
    const found = spawnSync("find", [hfCacheDir, "-name", "Google Chrome for Testing", "-type", "f"], {
      encoding: "utf8",
    }).stdout?.trim();
    if (found) candidates.push(found.split("\n")[0]);
  }
  const bin = findBinary(candidates);
  if (!bin) throw new Error("Chrome binary not found for UI sprite rendering");
  return bin;
}

function runCmd(bin, args, label = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 16000) stderr = stderr.slice(-8000);
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label || bin} failed (exit ${code}):\n${stderr.slice(-2000)}`));
    });
  });
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const results = new Array(items.length);
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Minimal Chrome DevTools Protocol client built on Node 24 native WebSocket + fetch.
 */
async function withChromePage(chromeBin, width, height, htmlPath, fn) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-fast-chrome-"));
  const chrome = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      `--window-size=${width},${height}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let wsUrl = null;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out starting Chrome CDP")), 20000);
    const onData = (buf) => {
      const text = buf.toString();
      const m = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        wsUrl = m[1];
        clearTimeout(timer);
        resolve();
      }
    };
    chrome.stderr.on("data", onData);
    chrome.stdout.on("data", onData);
    chrome.on("exit", (code) => {
      if (!wsUrl) {
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (${code})`));
      }
    });
  });

  // Get target page websocket URL
  const portMatch = wsUrl.match(/:(\d+)\//);
  const port = portMatch[1];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const waiters = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method && waiters.has(msg.method)) {
      const arr = waiters.get(msg.method);
      waiters.delete(msg.method);
      arr.forEach((r) => r(msg.params));
    }
  });

  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const onceEvent = (method) =>
    new Promise((resolve) => {
      const arr = waiters.get(method) || [];
      arr.push(resolve);
      waiters.set(method, arr);
    });

  try {
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const loadDone = onceEvent("Page.loadEventFired");
    await cdp("Page.navigate", { url: `file://${htmlPath}` });
    await loadDone;
    await cdp("Runtime.evaluate", {
      expression: "document.fonts ? document.fonts.ready.then(() => true) : true",
      awaitPromise: true,
    });
    return await fn(cdp);
  } finally {
    try {
      ws.close();
    } catch {}
    chrome.kill("SIGKILL");
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

/**
 * Render all static/semi-static UI elements as exact transparent PNGs in one Chrome pass.
 */
async function renderUiSprites({ episode, brand, episodeDir, scenesMeta, spriteDir, chromeBin }) {
  fs.mkdirSync(spriteDir, { recursive: true });
  const width = episode.resolution?.width ?? brand.resolution?.width ?? 1920;
  const height = episode.resolution?.height ?? brand.resolution?.height ?? 1080;
  const isPortrait = height > width;
  const styleMode = episode.styleMode || "comic";
  const isCinematic = styleMode === "cinematic";

  let logoDataUri = "";
  if (episode.brandLogo) {
    const logoPath = path.isAbsolute(episode.brandLogo)
      ? episode.brandLogo
      : path.resolve(episodeDir, episode.brandLogo);
    if (fs.existsSync(logoPath)) {
      logoDataUri = `data:image/jpeg;base64,${fs.readFileSync(logoPath).toString("base64")}`;
    }
  }

  const vignetteBg = isCinematic
    ? isPortrait
      ? `radial-gradient(ellipse at center, transparent 42%, rgba(6, 12, 24, 0.56) 100%),
         linear-gradient(to top, rgba(6, 12, 24, 0.90) 0%, rgba(6, 12, 24, 0.45) 22%, transparent 45%),
         linear-gradient(to bottom, rgba(6, 12, 24, 0.72) 0%, rgba(6, 12, 24, 0.25) 18%, transparent 34%)`
      : `radial-gradient(ellipse at center, transparent 48%, rgba(6, 12, 24, 0.58) 100%),
         linear-gradient(to top, rgba(6, 12, 24, 0.90) 0%, rgba(6, 12, 24, 0.40) 24%, transparent 50%)`
    : `radial-gradient(ellipse at center, transparent 52%, rgba(7, 22, 46, 0.58) 100%),
       linear-gradient(to top, rgba(7, 22, 46, 0.92) 0%, rgba(7, 22, 46, 0.42) 22%, transparent 48%),
       linear-gradient(to bottom, rgba(7, 22, 46, 0.45) 0%, transparent 18%)`;

  const bottomPx = isCinematic ? (isPortrait ? 235 : 68) : 58;
  const sidePadPx = isPortrait ? 96 : 120;
  const maxWidthPx = isPortrait ? 888 : 1680;
  const fontSizePx = isCinematic ? (isPortrait ? 44 : 50) : 56;

  // Build sprite tasks (each rendered cleanly inside #stage of exact WxH)
  const items = [];
  items.push({
    key: "vignette",
    fullFrame: true,
    html: `<div class="vignette"></div>`,
  });

  if (isCinematic) {
    items.push({
      key: "brand_chrome",
      fullFrame: true,
      html: `
        <div class="header-lockup">
          ${logoDataUri ? `<img class="logo-mark" src="${logoDataUri}" />` : ""}
          <span class="header-divider"></span>
          <div class="header-text">
            <div class="header-brand">${escapeHtml(brand.brandName)}</div>
            <div class="header-tagline">${escapeHtml(episode.tagline || brand.tagline)}</div>
          </div>
        </div>
        <div class="progress-track"></div>`,
    });
  } else {
    items.push({
      key: "brand_chrome",
      fullFrame: true,
      html: `
        <div class="disclaimer">${escapeHtml(brand.disclaimer)}</div>
        <div class="brand-pill"><span class="brand-dot"></span><span class="brand-name">${escapeHtml(brand.brandName)}</span></div>
        <div class="progress-track"></div>`,
    });
  }

  const closingCard = episode.closingCard || null;
  if (closingCard && (closingCard.duration || 0) > 0) {
    items.push({
      key: "closing_card",
      fullFrame: true,
      html: `
        <div class="closing-bg"></div>
        <div class="closing-center">
          ${logoDataUri ? `<img class="closing-logo" src="${logoDataUri}" />` : ""}
          <div class="closing-brand">${escapeHtml(closingCard.brandName || brand.brandName)}</div>
          <div class="closing-line"></div>
          <div class="closing-tagline">${escapeHtml(closingCard.tagline || brand.tagline)}</div>
        </div>`,
    });
  }

  // Overlays & Hero subtitles & Captions
  const captionList = [];
  let capIdx = 0;
  episode.scenes.forEach((sc, si) => {
    const tScene = scenesMeta[si];
    if (sc.overlay && sc.overlay.headline) {
      const ovType = sc.overlay.type || "badge";
      items.push({
        key: `ov_${sc.id}`,
        clipSelector: ".scene-overlay",
        pad: 48,
        html: `
          <div class="scene-overlay overlay-${ovType}">
            ${sc.overlay.kicker ? `<div class="ov-kicker">${escapeHtml(sc.overlay.kicker)}</div>` : ""}
            <div class="ov-headline">${escapeHtml(sc.overlay.headline)}</div>
          </div>`,
      });
    }
    if (isCinematic && Array.isArray(sc.heroSubtitles)) {
      sc.heroSubtitles.forEach((hs, hi) => {
        const pos = hs.position || "upper";
        const variant = hs.variant || "thesis";
        const showRule = variant === "hook" || variant === "quote";
        const linesHtml = (hs.lines || [])
          .map(
            (ln) =>
              `<div class="hero-line">${renderHighlightedChunk(ln.text, ln.highlights || [], "hero-hl")}</div>`
          )
          .join("");
        items.push({
          key: `hero_${sc.id}_${hi}`,
          clipSelector: ".hero-sub",
          pad: 24,
          html: `
            <div class="hero-sub hero-pos-${pos} hero-var-${variant}">
              ${showRule ? '<div class="hero-rule"></div>' : ""}
              <div class="hero-lines-box">${linesHtml}</div>
              ${showRule ? '<div class="hero-rule"></div>' : ""}
            </div>`,
        });
      });
    }
    for (const ln of tScene.lines) {
      for (const ch of ln.chunks) {
        const key = `cap_${String(capIdx).padStart(3, "0")}`;
        const chunkHtml = renderHighlightedChunk(ch.text, ln.highlights || [], "hl");
        items.push({
          key,
          fullFrame: false,
          html: `<div class="caption-line"><div class="caption-inner">${chunkHtml}</div></div>`,
        });
        captionList.push({
          key,
          start: ch.start,
          end: ch.end,
        });
        capIdx++;
      }
    }
  });

  const spritesHtmlPath = path.join(spriteDir, "sprites.html");
  const htmlDoc = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<link rel="stylesheet" href="${FONT_CDN}" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    width: ${width}px; height: ${height}px;
    overflow: hidden;
    background: transparent !important;
    font-family: ${FONT_FAMILY};
    color: #F5F2EA;
  }
  #stage {
    position: relative;
    width: ${width}px; height: ${height}px;
    overflow: hidden;
    background: transparent;
  }
  .vignette { position: absolute; inset: 0; background: ${vignetteBg}; }
  .header-lockup {
    position: absolute; top: ${isPortrait ? 72 : 18}px; left: ${isPortrait ? 32 : 24}px;
    padding: ${isPortrait ? "14px 36px 18px 16px" : "14px 42px 18px 18px"};
    background: radial-gradient(ellipse at 32% 45%, rgba(6, 12, 24, 0.68) 0%, rgba(6, 12, 24, 0.32) 60%, transparent 86%);
    border-radius: 16px; display: flex; align-items: center; gap: ${isPortrait ? 16 : 14}px;
  }
  .logo-mark { display: block; width: ${isPortrait ? 68 : 54}px; height: ${isPortrait ? 68 : 54}px; border-radius: 50%; object-fit: cover; border: 1.5px solid rgba(201, 173, 120, 0.75); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55); }
  .header-divider { display: block; width: 2px; height: ${isPortrait ? 50 : 42}px; background: linear-gradient(180deg, transparent, #C9AD78, transparent); }
  .header-text { display: flex; flex-direction: column; gap: 3px; }
  .header-brand { font-size: ${isPortrait ? 30 : 25}px; font-weight: 700; letter-spacing: 3px; color: #D8B878; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.85); }
  .header-tagline { font-size: ${isPortrait ? 16 : 14}px; font-weight: 500; letter-spacing: 2px; color: rgba(245, 242, 234, 0.85); text-shadow: 0 2px 8px rgba(0, 0, 0, 0.85); }
  .progress-track { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(245, 242, 234, 0.10); }
  .disclaimer { position: absolute; top: 26px; left: 36px; font-size: 24px; font-weight: 600; color: rgba(244, 242, 236, 0.94); -webkit-text-stroke: 1.5px #07162e; paint-order: stroke fill; text-shadow: 0 2px 6px rgba(0, 0, 0, 0.85); }
  .brand-pill { position: absolute; top: 24px; right: 36px; display: flex; align-items: center; gap: 10px; padding: 8px 18px; border-radius: 999px; background: rgba(7, 22, 46, 0.82); border: 1.5px solid rgba(214, 169, 74, 0.78); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45); }
  .brand-dot { display: block; width: 10px; height: 10px; border-radius: 50%; background: ${brand.colors.accent}; box-shadow: 0 0 10px ${brand.colors.accent}; }
  .brand-name { font-size: 22px; font-weight: 700; letter-spacing: 1px; color: ${brand.colors.accent}; }

  .scene-overlay { position: absolute; top: ${isPortrait ? 190 : 96}px; left: ${isPortrait ? 56 : 64}px; }
  .overlay-badge { padding: 16px 26px; border-radius: 12px; background: rgba(7, 22, 46, 0.88); border: 2px solid ${brand.colors.accent}; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55); }
  .overlay-stat_card { max-width: ${isPortrait ? 920 : 780}px; padding: 16px 24px; border-radius: 14px; background: linear-gradient(135deg, rgba(7, 22, 46, 0.9), rgba(23, 26, 33, 0.9)); border-left: 6px solid ${brand.colors.accent}; border-top: 1px solid rgba(47, 128, 237, 0.5); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6); }
  .overlay-closing_cta { padding: 18px 28px; border-radius: 14px; background: linear-gradient(135deg, rgba(7, 22, 46, 0.92), rgba(47, 128, 237, 0.28)); border: 2px solid ${brand.colors.accent}; box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6); }
  .ov-kicker { font-size: 20px; font-weight: 700; letter-spacing: 1.5px; color: ${brand.colors.accent}; margin-bottom: 4px; }
  .ov-headline { font-size: 28px; font-weight: 800; line-height: 1.25; color: ${brand.colors.text}; }

  .hero-sub { position: absolute; left: 64px; right: 64px; padding: 28px 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; text-align: center; background: radial-gradient(ellipse at center, rgba(6, 12, 24, 0.52) 0%, rgba(6, 12, 24, 0.20) 56%, transparent 80%); }
  .hero-pos-upper { top: ${isPortrait ? 270 : 140}px; }
  .hero-pos-center { top: ${isPortrait ? 660 : 340}px; }
  .hero-pos-lower_mid { bottom: ${isPortrait ? 430 : 210}px; }
  .hero-lines-box { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .hero-line { font-weight: 900; line-height: 1.22; letter-spacing: 2px; color: #F5F2EA; -webkit-text-stroke: 1.8px #C9AD78; paint-order: stroke fill; text-shadow: 0 4px 18px rgba(0, 0, 0, 0.85), 0 1px 4px rgba(0, 0, 0, 0.9); }
  .hero-var-hook .hero-line { font-size: ${isPortrait ? 72 : 84}px; }
  .hero-var-thesis .hero-line { font-size: ${isPortrait ? 62 : 70}px; }
  .hero-var-quote .hero-line { font-size: ${isPortrait ? 66 : 76}px; }
  .hero-var-closing .hero-line { font-size: ${isPortrait ? 68 : 78}px; }
  .hero-line .hero-hl { color: #D8B878; -webkit-text-stroke: 2px #0B0F17; paint-order: stroke fill; text-shadow: 0 4px 20px rgba(0, 0, 0, 0.95), 0 0 18px rgba(0, 0, 0, 0.65); }
  .hero-rule { display: block; width: ${isPortrait ? 420 : 560}px; height: 2px; background: linear-gradient(90deg, transparent 0%, #C9AD78 50%, transparent 100%); opacity: 0.85; }

  .closing-bg { position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, rgba(7, 14, 28, 0.68) 0%, rgba(11, 22, 42, 0.92) 55%, #070C16 100%); }
  .closing-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 0 72px; text-align: center; }
  .closing-logo { display: block; width: 148px; height: 148px; border-radius: 50%; object-fit: cover; border: 2px solid #C9AD78; box-shadow: 0 0 36px rgba(216, 184, 120, 0.35); }
  .closing-brand { font-size: ${isPortrait ? 58 : 64}px; font-weight: 900; letter-spacing: 6px; color: #D8B878; -webkit-text-stroke: 1.2px #12151C; paint-order: stroke fill; text-shadow: 0 4px 20px rgba(0, 0, 0, 0.85); }
  .closing-line { display: block; width: 340px; height: 2px; background: linear-gradient(90deg, transparent 0%, #C9AD78 50%, transparent 100%); }
  .closing-tagline { font-size: ${isPortrait ? 28 : 30}px; font-weight: 500; letter-spacing: 4px; color: #F5F2EA; opacity: 0.92; }

  .caption-line { position: absolute; left: 0; right: 0; bottom: ${bottomPx}px; display: flex; justify-content: center; align-items: center; padding: 0 ${sidePadPx}px; }
  .caption-inner { max-width: ${maxWidthPx}px; text-align: center; font-size: ${fontSizePx}px; font-weight: ${isCinematic ? 700 : 800}; line-height: 1.35; letter-spacing: 1px; color: #F5F2EA; -webkit-text-stroke: ${isCinematic ? "1.5px #0B0F17" : "4px #07162e"}; paint-order: stroke fill; text-shadow: 0 3px 12px rgba(0, 0, 0, 0.88); padding: 4px 12px; }
  .caption-inner .hl { display: inline-block; margin: 0 2px; color: ${isCinematic ? "#D8B878" : brand.colors.highlightText}; font-weight: 900; -webkit-text-stroke: ${isCinematic ? "1.5px #0B0F17" : "4.5px #07162e"}; paint-order: stroke fill; }
</style>
</head>
<body><div id="stage"></div></body>
</html>`;
  fs.writeFileSync(spritesHtmlPath, htmlDoc, "utf8");

  const spriteMeta = {};
  const needRender = [];
  for (const item of items) {
    const outPng = path.join(spriteDir, `${item.key}.png`);
    const metaJson = path.join(spriteDir, `${item.key}.json`);
    const hash = crypto.createHash("sha1").update(`${width}x${height}|${styleMode}|${item.html}`).digest("hex").slice(0, 12);
    if (fs.existsSync(outPng) && fs.existsSync(metaJson)) {
      try {
        const saved = JSON.parse(fs.readFileSync(metaJson, "utf8"));
        if (saved.hash === hash) {
          spriteMeta[item.key] = { path: outPng, x: saved.x, y: saved.y, width: saved.width, height: saved.height };
          continue;
        }
      } catch {}
    }
    needRender.push({ ...item, outPng, metaJson, hash });
  }

  if (needRender.length > 0) {
    await withChromePage(chromeBin, width, height, spritesHtmlPath, async (cdp) => {
      for (const item of needRender) {
        const res = await cdp("Runtime.evaluate", {
          expression: `(() => {
            const st = document.getElementById('stage');
            st.innerHTML = ${JSON.stringify(item.html)};
            if (${item.fullFrame ? "true" : "false"}) {
              return { x: 0, y: 0, width: ${width}, height: ${height} };
            }
            const sel = ${JSON.stringify(item.clipSelector || ".caption-inner")};
            const el = st.querySelector(sel);
            const r = el.getBoundingClientRect();
            const pad = ${Number(item.pad || 16)};
            const x = Math.max(0, Math.floor(r.left - pad));
            const y = Math.max(0, Math.floor(r.top - pad));
            const w = Math.min(${width} - x, Math.ceil(r.width + pad * 2));
            const h = Math.min(${height} - y, Math.ceil(r.height + pad * 2));
            return { x, y, width: w, height: h };
          })()`,
          returnByValue: true,
        });
        const box = res.result.value;
        const shot = await cdp("Page.captureScreenshot", {
          format: "png",
          omitBackground: true,
          clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 },
        });
        fs.writeFileSync(item.outPng, Buffer.from(shot.data, "base64"));
        fs.writeFileSync(item.metaJson, JSON.stringify({ hash: item.hash, ...box }), "utf8");
        spriteMeta[item.key] = { path: item.outPng, ...box };
      }
    });
  }

  return { spriteMeta, captionList };
}

function buildZoompanExpr(motion, totalFrames) {
  const N = Math.max(2, totalFrames);
  const denom = N - 1;
  switch (motion) {
    case "zoom_out":
      return `zoompan=z='1.10-0.10*on/${denom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    case "pan_left":
      return `zoompan=z='1.08':x='(iw-iw/zoom)*(1-on/${denom})':y='ih/2-(ih/zoom/2)'`;
    case "pan_right":
      return `zoompan=z='1.08':x='(iw-iw/zoom)*(on/${denom})':y='ih/2-(ih/zoom/2)'`;
    case "drift_up":
      return `zoompan=z='1.08+0.03*on/${denom}':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${denom})'`;
    case "hold_breathe":
      return `zoompan=z='1.00+0.04*on/${denom}':x='iw/2-(iw/zoom/2)':y='(ih/2-(ih/zoom/2))-(ih*0.008*on/${denom})'`;
    case "zoom_in":
    default:
      return `zoompan=z='1.00+0.08*on/${denom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
  }
}

async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv);
  if (!args.episode || !args.brand || !args.tts || !args.output) {
    console.error(
      "Usage: node render_fast.mjs --episode <episode.json> --brand <brand.json> --tts <tts_meta.json> --output <out.mp4> [--quality high|looks|draft] [--workers 2] [--start 0] [--end 15] [--no-gpu] [--no-cache]"
    );
    process.exit(1);
  }

  const episodePath = path.resolve(args.episode);
  const episodeDir = path.dirname(episodePath);
  const brand = JSON.parse(fs.readFileSync(path.resolve(args.brand), "utf8"));
  const episode = JSON.parse(fs.readFileSync(episodePath, "utf8"));
  const tts = JSON.parse(fs.readFileSync(path.resolve(args.tts), "utf8"));

  const ffmpegBin = findFfmpeg();
  const chromeBin = findChrome();
  const useVt = !args["no-gpu"] && hasVideoToolbox(ffmpegBin);
  const quality = args.quality || "high";
  const workers = Math.max(1, Number(args.workers || 2));

  const width = episode.resolution?.width ?? brand.resolution?.width ?? 1920;
  const height = episode.resolution?.height ?? brand.resolution?.height ?? 1080;
  const fps = Number(episode.resolution?.fps ?? brand.resolution?.fps ?? 30);
  const styleMode = episode.styleMode || "comic";
  const isCinematic = styleMode === "cinematic";
  const crossfade = isCinematic ? 0.42 : 0.28;
  const totalDuration = Number(tts.totalDuration.toFixed(3));
  const clipStartSec = Math.max(0, Number(args.start || 0));
  const clipEndSec = args.end ? Math.min(totalDuration, Number(args.end)) : totalDuration;
  const targetDur = Number((clipEndSec - clipStartSec).toFixed(3));
  if (targetDur <= 0) throw new Error("Invalid --start / --end range");

  const cacheRoot = path.join(episodeDir, ".fast_cache");
  const kbCacheDir = path.join(cacheRoot, "scenes_kb");
  const spriteDir = path.join(cacheRoot, "sprites");
  const segDir = path.join(cacheRoot, "segments");
  fs.mkdirSync(kbCacheDir, { recursive: true });
  fs.mkdirSync(spriteDir, { recursive: true });
  fs.rmSync(segDir, { recursive: true, force: true });
  fs.mkdirSync(segDir, { recursive: true });

  console.log(`[1/5] Rendering pixel-accurate Chrome UI sprites (${chromeBin.split("/").pop()})...`);
  const tSprites0 = Date.now();
  const { spriteMeta, captionList } = await renderUiSprites({
    episode,
    brand,
    episodeDir,
    scenesMeta: tts.scenes,
    spriteDir,
    chromeBin,
  });
  console.log(`      Done ${Object.keys(spriteMeta).length} sprites in ${((Date.now() - tSprites0) / 1000).toFixed(1)}s`);

  // Build scene timing entries matching build_composition.mjs
  const sceneEntries = episode.scenes.map((sc, idx) => {
    const tScene = tts.scenes[idx];
    const isLast = idx === episode.scenes.length - 1;
    const scStart = idx === 0 ? 0 : Number(Math.max(0, tScene.start - crossfade).toFixed(3));
    const scEnd = isLast ? totalDuration : Number(Math.min(totalDuration, tScene.end + 0.04).toFixed(3));
    const scDur = Number((scEnd - scStart).toFixed(3));
    const imgPath = path.join(episodeDir, "assets", "images", sc.image);
    if (!fs.existsSync(imgPath)) throw new Error(`Missing scene image: ${imgPath}`);
    return {
      ...sc,
      imgPath,
      tStart: tScene.start,
      tEnd: tScene.end,
      clipStart: scStart,
      clipEnd: scEnd,
      clipDur: scDur,
    };
  });

  // Active scenes intersecting [clipStartSec, clipEndSec]
  const activeScenes = sceneEntries.filter((sc) => sc.clipEnd > clipStartSec && sc.clipStart < clipEndSec);

  console.log(`[2/5] Rendering ${activeScenes.length} Ken Burns scene clips (workers=${workers}, ${useVt ? "VideoToolbox" : "libx264"})...`);
  const tKb0 = Date.now();
  // 1.33x supersample (2560x1440) with single-frame zoompan input (NO -loop 1) avoids 4K sws_scale per frame!
  const zoomScaleW = Math.round(width * 1.3333);
  const zoomScaleH = Math.round(height * 1.3333);

  const sceneClipPaths = await runPool(activeScenes, workers, async (sc) => {
    const frames = Math.max(2, Math.round(sc.clipDur * fps));
    const stat = fs.statSync(sc.imgPath);
    const hash = crypto
      .createHash("sha1")
      .update(`${sc.imgPath}|${stat.mtimeMs}|${stat.size}|${sc.motion}|${frames}|${zoomScaleW}x${zoomScaleH}|${fps}`)
      .digest("hex")
      .slice(0, 14);
    const outClip = path.join(kbCacheDir, `${sc.id}_${hash}.mp4`);
    if (!args["no-cache"] && fs.existsSync(outClip) && fs.statSync(outClip).size > 1024) {
      return { sc, outClip };
    }
    const zp = buildZoompanExpr(sc.motion, frames);
    const vf = `scale=${zoomScaleW}:${zoomScaleH}:force_original_aspect_ratio=increase,crop=${zoomScaleW}:${zoomScaleH},${zp}:d=${frames}:s=${width}x${height}:fps=${fps},format=yuv420p`;
    const encArgs = useVt
      ? ["-c:v", "h264_videotoolbox", "-b:v", "22M", "-profile:v", "high"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "12"];
    await runCmd(
      ffmpegBin,
      ["-y", "-i", sc.imgPath, "-vf", vf, ...encArgs, "-an", outClip],
      `kb-${sc.id}`
    );
    return { sc, outClip };
  });
  console.log(`      Ken Burns clips ready in ${((Date.now() - tKb0) / 1000).toFixed(1)}s`);

  console.log(`[3/5] Assembling base timeline with transitions + vignette + brand chrome...`);
  const tBase0 = Date.now();
  const baseVideo = path.join(segDir, "base_timeline.mp4");
  {
    const ffArgs = ["-y"];
    sceneClipPaths.forEach(({ outClip }) => ffArgs.push("-i", outClip));
    const vigIdx = sceneClipPaths.length;
    const chromeIdx = vigIdx + 1;
    ffArgs.push("-i", spriteMeta.vignette.path, "-i", spriteMeta.brand_chrome.path);

    const filters = [];
    // Chain xfade across active scenes
    let curLabel = "[0:v]";
    let timelineDur = activeScenes[0].clipDur;
    for (let i = 1; i < activeScenes.length; i++) {
      const sc = activeScenes[i];
      const offset = Number(Math.max(0, sc.clipStart - activeScenes[0].clipStart).toFixed(3));
      const xType = sc.transition === "dip_black" ? "fadeblack" : sc.transition === "soft_wipe" ? "slideleft" : "fade";
      const nextLabel = i === activeScenes.length - 1 ? "[vx]" : `[xf${i}]`;
      filters.push(`${curLabel}[${i}:v]xfade=transition=${xType}:duration=${crossfade}:offset=${offset}${nextLabel}`);
      curLabel = nextLabel;
      timelineDur = offset + sc.clipDur;
    }
    if (activeScenes.length === 1) {
      filters.push(`[0:v]null[vx]`);
    }

    // Trim to exact requested [clipStartSec, clipEndSec] window relative to activeScenes[0].clipStart
    const trimStart = Number(Math.max(0, clipStartSec - activeScenes[0].clipStart).toFixed(3));
    filters.push(`[vx]trim=start=${trimStart}:duration=${targetDur},setpts=PTS-STARTPTS[vtrim]`);
    // Apply vignette across full video
    filters.push(`[vtrim][${vigIdx}:v]overlay=0:0:shortest=0[vvig]`);
    // Apply brand chrome up to closing card start
    const closingDur = episode.closingCard?.duration ? Math.min(4.0, episode.closingCard.duration) : 0;
    const closingStart = closingDur > 0 ? Math.max(0, totalDuration - closingDur) : totalDuration + 10;
    const relClosingStart = closingStart - clipStartSec;
    if (relClosingStart > 0 && relClosingStart < targetDur) {
      filters.push(`[vvig][${chromeIdx}:v]overlay=0:0:enable='lt(t,${relClosingStart.toFixed(3)})'[vchr]`);
    } else if (relClosingStart <= 0) {
      filters.push(`[vvig]null[vchr]`);
    } else {
      filters.push(`[vvig][${chromeIdx}:v]overlay=0:0[vchr]`);
    }
    // Bottom progress bar (#D8B878 champagne-gold over brand chrome track)
    const barEnd = Math.min(targetDur, Math.max(0, relClosingStart));
    if (barEnd > 0.05) {
      const totalBarT = Math.max(1, closingDur > 0 ? closingStart : totalDuration);
      filters.push(
        `[vchr]drawbox=x=0:y=${height - 4}:w='min(${width},max(1,${width}*(t+${clipStartSec.toFixed(3)})/${totalBarT.toFixed(3)}))':h=4:color=0xD8B878:t=fill:enable='lt(t,${barEnd.toFixed(3)})',format=yuv420p[vbase]`
      );
    } else {
      filters.push(`[vchr]format=yuv420p[vbase]`);
    }

    const encArgs = useVt
      ? ["-c:v", "h264_videotoolbox", "-b:v", "18M", "-profile:v", "high", "-g", String(fps)]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-g", String(fps)];
    ffArgs.push("-filter_complex", filters.join(";"), "-map", "[vbase]", ...encArgs, "-r", String(fps), baseVideo);
    await runCmd(ffmpegBin, ffArgs, "base-timeline");
  }
  console.log(`      Base timeline built in ${((Date.now() - tBase0) / 1000).toFixed(1)}s`);

  console.log(`[4/5] Compositing overlays, hero quotes, and captions across segments...`);
  const tSeg0 = Date.now();
  // Build frame-aligned ~25s segments so each FFmpeg pass holds only ~15-25 PNG overlays
  const totalFrames = Math.round(targetDur * fps);
  const segLenFrames = 25 * fps;
  const segments = [];
  for (let f0 = 0; f0 < totalFrames; f0 += segLenFrames) {
    const f1 = Math.min(totalFrames, f0 + segLenFrames);
    segments.push({
      idx: segments.length,
      f0,
      f1,
      t0: Number((f0 / fps).toFixed(4)),
      t1: Number((f1 / fps).toFixed(4)),
      dur: Number(((f1 - f0) / fps).toFixed(4)),
    });
  }

  // Collect timed overlay events relative to clipStartSec
  const overlayEvents = [];
  sceneEntries.forEach((sc, si) => {
    const tScene = tts.scenes[si];
    if (sc.overlay && sc.overlay.headline && spriteMeta[`ov_${sc.id}`]) {
      const st = Math.max(sc.clipStart, tScene.start + 0.35);
      const en = Math.max(st + 0.6, (si === sceneEntries.length - 1 ? totalDuration : tScene.end + 0.04) - 0.35);
      overlayEvents.push({ ...spriteMeta[`ov_${sc.id}`], start: st - clipStartSec, end: en - clipStartSec, fade: true });
    }
    if (isCinematic && Array.isArray(sc.heroSubtitles)) {
      sc.heroSubtitles.forEach((hs, hi) => {
        const sp = spriteMeta[`hero_${sc.id}_${hi}`];
        if (!sp) return;
        const hStart = sc.clipStart + (hs.startOffset ?? 0.3);
        const maxDur = Math.max(0.8, (si === sceneEntries.length - 1 ? totalDuration : tScene.end) - hStart - 0.15);
        const hDur = Math.min(hs.duration ?? 2.8, maxDur);
        overlayEvents.push({ ...sp, start: hStart - clipStartSec, end: hStart + hDur - clipStartSec, fade: true });
      });
    }
  });
  if (spriteMeta.closing_card) {
    const closingDur = Math.min(4.0, episode.closingCard?.duration || 3.5);
    const closingStart = Math.max(0, totalDuration - closingDur);
    overlayEvents.push({ ...spriteMeta.closing_card, start: closingStart - clipStartSec, end: totalDuration - clipStartSec, fade: true });
  }
  captionList.forEach((c) => {
    const sp = spriteMeta[c.key];
    overlayEvents.push({ ...sp, start: c.start - clipStartSec, end: c.end - clipStartSec, fade: false });
  });

  const finalVBitrate = quality === "draft" ? "6M" : quality === "looks" ? "10M" : "13M";
  const finalCrf = quality === "draft" ? "23" : quality === "looks" ? "18" : "16";
  const segOutputs = await runPool(segments, workers, async (seg) => {
    const segOut = path.join(segDir, `seg_${String(seg.idx).padStart(3, "0")}.mp4`);
    const activeOvs = overlayEvents.filter((o) => o.end > seg.t0 && o.start < seg.t1);

    const ffArgs = ["-y", "-ss", seg.t0.toFixed(4), "-t", seg.dur.toFixed(4), "-i", baseVideo];
    activeOvs.forEach((o) => {
      if (o.fade) {
        ffArgs.push("-framerate", String(fps), "-loop", "1", "-t", seg.dur.toFixed(4), "-i", o.path);
      } else {
        ffArgs.push("-i", o.path);
      }
    });

    const filters = [];
    let cur = "[0:v]";
    activeOvs.forEach((o, oi) => {
      const inIdx = oi + 1;
      const locStart = Math.max(0, o.start - seg.t0);
      const locEnd = Math.min(seg.dur, o.end - seg.t0);
      const next = oi === activeOvs.length - 1 ? "[vout]" : `[vo${oi}]`;
      if (o.fade) {
        const dur = Math.max(0.2, locEnd - locStart);
        const fIn = Math.min(0.4, dur * 0.35);
        const fOut = Math.min(0.35, dur * 0.35);
        const fOutAt = Math.max(locStart + fIn, locEnd - fOut);
        filters.push(
          `[${inIdx}:v]format=rgba,fade=t=in:st=${locStart.toFixed(3)}:d=${fIn.toFixed(3)}:alpha=1,fade=t=out:st=${fOutAt.toFixed(3)}:d=${fOut.toFixed(3)}:alpha=1[ovl${oi}]`
        );
        filters.push(
          `${cur}[ovl${oi}]overlay=${o.x}:${o.y}:enable='between(t,${locStart.toFixed(3)},${locEnd.toFixed(3)})'${next}`
        );
      } else {
        filters.push(
          `${cur}[${inIdx}:v]overlay=${o.x}:${o.y}:enable='between(t,${locStart.toFixed(3)},${locEnd.toFixed(3)})'${next}`
        );
      }
      cur = next;
    });

    if (activeOvs.length === 0) filters.push("[0:v]null[vout]");
    else filters.push(`${cur}format=yuv420p[vfinal]`);
    const mapLabel = activeOvs.length === 0 ? "[vout]" : "[vfinal]";

    const encArgs = useVt
      ? ["-c:v", "h264_videotoolbox", "-b:v", finalVBitrate, "-profile:v", "high", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
      : ["-c:v", "libx264", "-preset", "fast", "-crf", finalCrf, "-profile:v", "high", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"];

    ffArgs.push("-filter_complex", filters.join(";"), "-map", mapLabel, ...encArgs, "-r", String(fps), "-an", segOut);
    await runCmd(ffmpegBin, ffArgs, `seg-${seg.idx}`);
    return segOut;
  });
  console.log(`      Segments encoded in ${((Date.now() - tSeg0) / 1000).toFixed(1)}s`);

  console.log(`[5/5] Mixing audio & assembling final MP4 -> ${args.output} ...`);
  const concatList = path.join(segDir, "concat.txt");
  fs.writeFileSync(concatList, segOutputs.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
  const vidSilent = path.join(segDir, "video_silent.mp4");
  await runCmd(ffmpegBin, ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", vidSilent], "concat");

  // Audio mix: narration + bgm + sfx
  const narWav = tts.narrationPath && fs.existsSync(tts.narrationPath) ? tts.narrationPath : path.join(episodeDir, "assets/audio/narration.wav");
  const bgmWav = path.join(episodeDir, "assets/audio/bgm.wav");
  const bgmVol = episode.bgm?.volume ?? brand.audio.bgmVolume ?? 0.16;
  const narVol = brand.audio.narrationVolume ?? 1.0;

  const aArgs = ["-y", "-i", vidSilent, "-ss", clipStartSec.toFixed(3), "-t", targetDur.toFixed(3), "-i", narWav];
  const aFilters = [`[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${narVol}[an]`];
  const mixInputs = ["[an]"];
  let nextAIdx = 2;

  if (fs.existsSync(bgmWav) && episode.bgm?.mode !== "none") {
    aArgs.push("-ss", clipStartSec.toFixed(3), "-t", targetDur.toFixed(3), "-i", bgmWav);
    aFilters.push(`[${nextAIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${bgmVol}[abgm]`);
    mixInputs.push("[abgm]");
    nextAIdx++;
  }

  const skillSfxRoot = "/Users/rongxianpang/.agents/skills/hyperframes-media/assets/sfx";
  episode.scenes.forEach((sc, idx) => {
    if (idx === 0) return;
    if (isCinematic && !sc.sfx) return;
    const sfxFile = sc.sfx || (idx === episode.scenes.length - 1 ? "chime.mp3" : "whoosh-short.mp3");
    const sfxPath = path.join(skillSfxRoot, sfxFile);
    if (!fs.existsSync(sfxPath)) return;
    const tScene = tts.scenes[idx];
    const sfxStart = Math.max(0, tScene.start - 0.12) - clipStartSec;
    if (sfxStart < -0.5 || sfxStart >= targetDur) return;
    const delayMs = Math.max(0, Math.round(sfxStart * 1000));
    const vol = isCinematic ? 0.14 : Number((brand.audio.sfxVolume * 0.7).toFixed(2));
    aArgs.push("-i", sfxPath);
    aFilters.push(`[${nextAIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${vol},adelay=${delayMs}|${delayMs}[asfx${nextAIdx}]`);
    mixInputs.push(`[asfx${nextAIdx}]`);
    nextAIdx++;
  });

  aFilters.push(`${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0[aout]`);
  const outMp4 = path.resolve(args.output);
  aArgs.push("-filter_complex", aFilters.join(";"), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outMp4);
  await runCmd(ffmpegBin, aArgs, "final-mux");

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  const szMb = (fs.statSync(outMp4).size / (1024 * 1024)).toFixed(1);
  console.log(`Done (${elapsed}s): ${outMp4} (${szMb} MB, ${targetDur}s)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
