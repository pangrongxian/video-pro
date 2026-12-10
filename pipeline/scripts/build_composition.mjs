#!/usr/bin/env node
/**
 * Generate a modular, deterministic, seek-safe HyperFrames project
 * (index.html + compositions/*.html + assets/) from brand.json, episode.json, and tts_meta.json.
 * Supports two visual modes:
 *   - "comic": 16:9 comic-style pipeline (default, backwards-compatible)
 *   - "cinematic": 9:16 / 16:9 film-grade cognitive narrative with 3-layer Solution-A subtitles
 */

import fs from "node:fs";
import path from "node:path";

const FONT_CDN =
  "https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@500;700;900&display=swap";
const FONT_FAMILY = '"Noto Sans SC", sans-serif';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, "");
    args[k] = argv[i + 1];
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
  if (valid.length === 0) {
    return escapeHtml(text);
  }
  const sorted = [...valid].sort((a, b) => b.length - a.length);
  const escapedPatterns = sorted.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escapedPatterns.join("|")})`, "g");
  const parts = text.split(regex);
  return parts
    .filter((p) => p.length > 0)
    .map((part) => {
      if (sorted.includes(part)) {
        return `<span class="${hlClass}">${escapeHtml(part)}</span>`;
      }
      return `<span>${escapeHtml(part)}</span>`;
    })
    .join("");
}

function copyIfExists(src, dest) {
  if (!src || !fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function wrapSubComposition({ id, width, height, duration, styleCss, bodyHtml, scriptJs }) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(id)}</title>
  </head>
  <body>
    <template>
      <link rel="stylesheet" href="${FONT_CDN}" />
      <style>
${styleCss}
      </style>
      <div id="root" data-composition-id="${escapeHtml(id)}" data-width="${width}" data-height="${height}" data-duration="${duration}">
${bodyHtml}
      </div>
      <script>
${scriptJs}
      </script>
    </template>
  </body>
</html>
`;
}

function buildSceneSubComp({
  sc,
  idx,
  width,
  height,
  clipDur,
  crossfade,
  brand,
  styleMode,
  isPortrait,
}) {
  const compId = `scene-${sc.id}`;
  const isCinematic = styleMode === "cinematic";
  const hasOverlay = Boolean(sc.overlay && sc.overlay.headline);
  const ovType = sc.overlay?.type || "badge";
  const localOvStart = Number(Math.max(0.25, sc.start - sc.clipStart + 0.35).toFixed(3));
  const localOvEnd = Number(Math.max(localOvStart + 0.6, clipDur - 0.35).toFixed(3));

  const heroSubs = isCinematic && Array.isArray(sc.heroSubtitles) ? sc.heroSubtitles : [];
  const heroHtml = heroSubs
    .map((hs, hi) => {
      const pos = hs.position || "upper";
      const variant = hs.variant || "thesis";
      const linesHtml = (hs.lines || [])
        .map(
          (ln) =>
            `<div class="hero-line">${renderHighlightedChunk(
              ln.text,
              ln.highlights || [],
              "hero-hl"
            )}</div>`
        )
        .join("\n            ");
      const showRule = variant === "hook" || variant === "quote";
      return `
        <div id="${compId}-hero-${hi}" class="hero-sub hero-pos-${pos} hero-var-${variant}">
          ${showRule ? '<div class="hero-rule"></div>' : ""}
          <div class="hero-lines-box">
            ${linesHtml}
          </div>
          ${showRule ? '<div class="hero-rule"></div>' : ""}
        </div>`;
    })
    .join("\n");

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

  const styleCss = `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          overflow: hidden;
          font-family: ${FONT_FAMILY};
          color: #F5F2EA;
        }
        .media-wrap {
          position: absolute;
          inset: 0;
          overflow: hidden;
        }
        .scene-img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
          transform-origin: center center;
          will-change: transform;
        }
        .vignette {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: ${vignetteBg};
        }
        .scene-overlay {
          position: absolute;
          top: ${isPortrait ? 190 : 96}px;
          left: ${isPortrait ? 56 : 64}px;
          opacity: 0;
          pointer-events: none;
        }
        .overlay-badge {
          padding: 16px 26px;
          border-radius: 12px;
          background: rgba(7, 22, 46, 0.88);
          border: 2px solid ${brand.colors.accent};
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
        }
        .overlay-stat_card {
          max-width: ${isPortrait ? 920 : 780}px;
          padding: 16px 24px;
          border-radius: 14px;
          background: linear-gradient(135deg, rgba(7, 22, 46, 0.9), rgba(23, 26, 33, 0.9));
          border-left: 6px solid ${brand.colors.accent};
          border-top: 1px solid rgba(47, 128, 237, 0.5);
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
        }
        .overlay-closing_cta {
          padding: 18px 28px;
          border-radius: 14px;
          background: linear-gradient(135deg, rgba(7, 22, 46, 0.92), rgba(47, 128, 237, 0.28));
          border: 2px solid ${brand.colors.accent};
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
        }
        .ov-kicker {
          font-size: 20px;
          font-weight: 700;
          letter-spacing: 1.5px;
          color: ${brand.colors.accent};
          margin-bottom: 4px;
        }
        .ov-headline {
          font-size: 28px;
          font-weight: 800;
          line-height: 1.25;
          color: ${brand.colors.text};
        }

        /* Cinematic Layer 1 & Layer 3 Hero Subtitles (Solution A: #F5F2EA fill + #C9AD78 thin stroke + soft shadow) */
        .hero-sub {
          position: absolute;
          left: 64px;
          right: 64px;
          padding: 28px 64px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
          text-align: center;
          background: radial-gradient(ellipse at center, rgba(6, 12, 24, 0.52) 0%, rgba(6, 12, 24, 0.20) 56%, transparent 80%);
          opacity: 0;
          pointer-events: none;
        }
        .hero-pos-upper {
          top: ${isPortrait ? 270 : 140}px;
        }
        .hero-pos-center {
          top: ${isPortrait ? 660 : 340}px;
        }
        .hero-pos-lower_mid {
          bottom: ${isPortrait ? 430 : 210}px;
        }
        .hero-lines-box {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
        }
        .hero-line {
          font-weight: 900;
          line-height: 1.22;
          letter-spacing: 2px;
          color: #F5F2EA;
          -webkit-text-stroke: 1.8px #C9AD78;
          paint-order: stroke fill;
          text-shadow:
            0 4px 18px rgba(0, 0, 0, 0.85),
            0 1px 4px rgba(0, 0, 0, 0.9);
        }
        .hero-var-hook .hero-line {
          font-size: ${isPortrait ? 72 : 84}px;
        }
        .hero-var-thesis .hero-line {
          font-size: ${isPortrait ? 62 : 70}px;
        }
        .hero-var-quote .hero-line {
          font-size: ${isPortrait ? 66 : 76}px;
        }
        .hero-var-closing .hero-line {
          font-size: ${isPortrait ? 68 : 78}px;
        }
        .hero-line .hero-hl {
          color: #D8B878;
          -webkit-text-stroke: 2px #0B0F17;
          paint-order: stroke fill;
          text-shadow:
            0 4px 20px rgba(0, 0, 0, 0.95),
            0 0 18px rgba(0, 0, 0, 0.65);
        }
        .hero-rule {
          display: block;
          width: ${isPortrait ? 420 : 560}px;
          height: 2px;
          background: linear-gradient(90deg, transparent 0%, #C9AD78 50%, transparent 100%);
          opacity: 0.85;
        }`;

  const bodyHtml = `
        <div class="media-wrap" data-layout-allow-overflow>
          <img id="${compId}-img" class="scene-img" src="assets/images/${escapeHtml(sc.image)}" alt="${escapeHtml(sc.id)}" />
        </div>
        <div class="vignette"></div>
        ${heroHtml}
        ${
          hasOverlay
            ? `<div id="${compId}-ov" class="scene-overlay overlay-${ovType}">
          ${sc.overlay.kicker ? `<div class="ov-kicker">${escapeHtml(sc.overlay.kicker)}</div>` : ""}
          <div class="ov-headline">${escapeHtml(sc.overlay.headline)}</div>
        </div>`
            : ""
        }`;

  const motion = sc.motion || "zoom_in";
  let fromVars = "{ scale: 1.0, x: 0, y: 0 }";
  let toVars = `{ scale: 1.08, x: 0, y: 0, duration: ${clipDur}, ease: "none" }`;
  if (motion === "zoom_out") {
    fromVars = "{ scale: 1.10, x: 0, y: 0 }";
    toVars = `{ scale: 1.0, x: 0, y: 0, duration: ${clipDur}, ease: "none" }`;
  } else if (motion === "pan_left") {
    fromVars = "{ scale: 1.09, x: 32, y: 0 }";
    toVars = `{ scale: 1.09, x: -32, y: 0, duration: ${clipDur}, ease: "none" }`;
  } else if (motion === "pan_right") {
    fromVars = "{ scale: 1.09, x: -32, y: 0 }";
    toVars = `{ scale: 1.09, x: 32, y: 0, duration: ${clipDur}, ease: "none" }`;
  } else if (motion === "drift_up") {
    fromVars = "{ scale: 1.08, x: 0, y: 24 }";
    toVars = `{ scale: 1.11, x: 0, y: -24, duration: ${clipDur}, ease: "none" }`;
  } else if (motion === "hold_breathe") {
    fromVars = "{ scale: 1.0, x: 0, y: 0 }";
    toVars = `{ scale: 1.04, x: 0, y: -8, duration: ${clipDur}, ease: "none" }`;
  }

  const transition = sc.transition || "crossfade";
  let transitionJs = "";
  if (idx > 0) {
    if (transition === "dip_black") {
      transitionJs = `tl.fromTo("#root", { opacity: 0 }, { opacity: 1, duration: 0.45, ease: "power2.out" }, 0.12);`;
    } else if (transition === "soft_wipe") {
      transitionJs = `tl.fromTo("#root", { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: ${crossfade}, ease: "power2.out" }, 0);`;
    } else {
      transitionJs = `tl.fromTo("#root", { opacity: 0 }, { opacity: 1, duration: ${crossfade}, ease: "power1.out" }, 0);`;
    }
  }

  const heroTimelineJs = heroSubs
    .map((hs, hi) => {
      const hStart = Number((hs.startOffset ?? 0.3).toFixed(3));
      const maxDur = Math.max(0.8, clipDur - hStart - 0.15);
      const hDur = Number(Math.min(hs.duration ?? 2.8, maxDur).toFixed(3));
      const hEnd = Number((hStart + hDur).toFixed(3));
      const fadeOutAt = Number(Math.max(hStart + 0.3, hEnd - 0.35).toFixed(3));
      return `
        tl.fromTo(
          "#${compId}-hero-${hi}",
          { opacity: 0, y: 12, scale: 0.97 },
          { opacity: 1, y: 0, scale: 1.0, duration: 0.48, ease: "power2.out" },
          ${hStart}
        );
        tl.to(
          "#${compId}-hero-${hi}",
          { opacity: 0, duration: 0.35, ease: "power1.in" },
          ${fadeOutAt}
        );`;
    })
    .join("\n");

  const scriptJs = `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        ${transitionJs}
        tl.fromTo("#${compId}-img", ${fromVars}, ${toVars}, 0);
        ${heroTimelineJs}
        ${
          hasOverlay
            ? `tl.fromTo("#${compId}-ov", { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.35, ease: "power3.out" }, ${localOvStart});
        tl.to("#${compId}-ov", { opacity: 0, x: -12, duration: 0.25, ease: "power2.in" }, ${localOvEnd});`
            : ""
        }
        window.__timelines["${compId}"] = tl;`;

  return {
    compId,
    html: wrapSubComposition({ id: compId, width, height, duration: clipDur, styleCss, bodyHtml, scriptJs }),
  };
}

function buildOpeningHookSubComp({ width, height, hookDuration, firstImage, hookTitleLines, brand }) {
  const compId = "opening-hook";
  const hookLinesHtml = hookTitleLines
    .map((line) => `<div class="hook-title-line">${escapeHtml(line)}</div>`)
    .join("\n          ");

  const styleCss = `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          overflow: hidden;
          font-family: ${FONT_FAMILY};
          color: ${brand.colors.text};
        }
        .hook-backdrop {
          position: absolute;
          inset: -40px;
          background-image: url("assets/images/${escapeHtml(firstImage)}");
          background-size: cover;
          background-position: center;
          filter: blur(22px) brightness(0.35) saturate(1.15);
        }
        .hook-tint {
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at center, rgba(47, 128, 237, 0.16) 0%, rgba(7, 22, 46, 0.78) 100%);
        }
        .hook-stage {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .hook-card {
          position: relative;
          width: 1260px;
          height: 708px;
          border-radius: 16px;
          overflow: hidden;
          border: 4px solid ${brand.colors.accent};
          box-shadow:
            0 0 0 3px rgba(255, 59, 48, 0.55),
            0 28px 90px rgba(0, 0, 0, 0.78),
            0 0 60px rgba(47, 128, 237, 0.35);
        }
        .hook-card-bg {
          position: absolute;
          inset: 0;
          background-image: url("assets/images/${escapeHtml(firstImage)}");
          background-size: cover;
          background-position: center;
        }
        .hook-card-scrim {
          position: absolute;
          inset: 0;
          background: linear-gradient(
            to bottom,
            rgba(7, 22, 46, 0.38) 0%,
            rgba(7, 22, 46, 0.75) 50%,
            rgba(7, 22, 46, 0.48) 100%
          );
        }
        .hook-title-wrap {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 14px;
          padding: 40px 64px;
          text-align: center;
        }
        .hook-title-line {
          font-size: 90px;
          font-weight: 900;
          line-height: 1.16;
          letter-spacing: 2px;
          color: #ffd447;
          -webkit-text-stroke: 3.5px #07162e;
          paint-order: stroke fill;
          text-shadow:
            0 4px 0 #991b1b,
            0 10px 28px rgba(0, 0, 0, 0.85);
        }`;

  const bodyHtml = `
        <div class="hook-backdrop"></div>
        <div class="hook-tint"></div>
        <div class="hook-stage">
          <div id="${compId}-card" class="hook-card">
            <div class="hook-card-bg"></div>
            <div class="hook-card-scrim"></div>
            <div class="hook-title-wrap">
              ${hookLinesHtml}
            </div>
          </div>
        </div>`;

  const fadeOutAt = Number(Math.max(0.5, hookDuration - 0.36).toFixed(3));
  const scriptJs = `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        tl.fromTo(
          "#${compId}-card",
          { scale: 0.82, opacity: 0 },
          { scale: 1.0, opacity: 1, duration: 0.42, ease: "back.out(1.4)" },
          0.04
        );
        tl.fromTo(
          ".hook-title-line",
          { y: 24, opacity: 0, scale: 0.94 },
          { y: 0, opacity: 1, scale: 1, duration: 0.36, stagger: 0.1, ease: "power3.out" },
          0.14
        );
        tl.to("#root", { opacity: 0, duration: 0.36, ease: "power2.inOut" }, ${fadeOutAt});
        window.__timelines["${compId}"] = tl;`;

  return wrapSubComposition({ id: compId, width, height, duration: hookDuration, styleCss, bodyHtml, scriptJs });
}

function buildClosingCardSubComp({ width, height, closingDur, closingCard, hasLogo, brand }) {
  const compId = "closing-card";
  const isPortrait = height > width;
  const brandTitle = closingCard.brandName || brand.brandName;
  const tagline = closingCard.tagline || brand.tagline;

  const styleCss = `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          overflow: hidden;
          font-family: ${FONT_FAMILY};
          color: #F5F2EA;
        }
        .closing-bg {
          position: absolute;
          inset: 0;
          background:
            radial-gradient(circle at 50% 42%, rgba(7, 14, 28, 0.68) 0%, rgba(11, 22, 42, 0.92) 55%, #070C16 100%);
        }
        .closing-center {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 22px;
          padding: 0 72px;
          text-align: center;
        }
        .closing-logo {
          display: block;
          width: 148px;
          height: 148px;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid #C9AD78;
          box-shadow: 0 0 36px rgba(216, 184, 120, 0.35);
        }
        .closing-brand {
          font-size: ${isPortrait ? 58 : 64}px;
          font-weight: 900;
          letter-spacing: 6px;
          color: #D8B878;
          -webkit-text-stroke: 1.2px #12151C;
          paint-order: stroke fill;
          text-shadow: 0 4px 20px rgba(0, 0, 0, 0.85);
        }
        .closing-line {
          display: block;
          width: 340px;
          height: 2px;
          background: linear-gradient(90deg, transparent 0%, #C9AD78 50%, transparent 100%);
        }
        .closing-tagline {
          font-size: ${isPortrait ? 28 : 30}px;
          font-weight: 500;
          letter-spacing: 4px;
          color: #F5F2EA;
          opacity: 0.92;
        }`;

  const bodyHtml = `
        <div class="closing-bg"></div>
        <div id="${compId}-wrap" class="closing-center">
          ${hasLogo ? `<img id="${compId}-logo" class="closing-logo" src="assets/brand/logo.jpg" alt="logo" />` : ""}
          <div id="${compId}-brand" class="closing-brand">${escapeHtml(brandTitle)}</div>
          <div class="closing-line"></div>
          <div id="${compId}-tag" class="closing-tagline">${escapeHtml(tagline)}</div>
        </div>`;

  const scriptJs = `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        tl.fromTo("#root", { opacity: 0 }, { opacity: 1, duration: 0.55, ease: "power2.out" }, 0);
        tl.fromTo("#${compId}-wrap", { y: 16, scale: 0.97 }, { y: 0, scale: 1, duration: 0.7, ease: "power2.out" }, 0.05);
        window.__timelines["${compId}"] = tl;`;

  return wrapSubComposition({ id: compId, width, height, duration: closingDur, styleCss, bodyHtml, scriptJs });
}

function buildBrandChromeSubComp({
  width,
  height,
  totalDuration,
  brand,
  styleMode,
  hasLogo,
  tagline,
}) {
  const compId = "brand-chrome";
  const isCinematic = styleMode === "cinematic";
  const isPortrait = height > width;

  if (isCinematic) {
    const styleCss = `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          pointer-events: none;
          font-family: ${FONT_FAMILY};
          color: #F5F2EA;
        }
        .header-lockup {
          position: absolute;
          top: ${isPortrait ? 72 : 18}px;
          left: ${isPortrait ? 32 : 24}px;
          padding: ${isPortrait ? "14px 36px 18px 16px" : "14px 42px 18px 18px"};
          background: radial-gradient(ellipse at 32% 45%, rgba(6, 12, 24, 0.68) 0%, rgba(6, 12, 24, 0.32) 60%, transparent 86%);
          border-radius: 16px;
          display: flex;
          align-items: center;
          gap: ${isPortrait ? 16 : 14}px;
        }
        .logo-mark {
          display: block;
          width: ${isPortrait ? 68 : 54}px;
          height: ${isPortrait ? 68 : 54}px;
          border-radius: 50%;
          object-fit: cover;
          border: 1.5px solid rgba(201, 173, 120, 0.75);
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55);
        }
        .header-divider {
          display: block;
          width: 2px;
          height: ${isPortrait ? 50 : 42}px;
          background: linear-gradient(180deg, transparent, #C9AD78, transparent);
        }
        .header-text {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .header-brand {
          font-size: ${isPortrait ? 30 : 25}px;
          font-weight: 700;
          letter-spacing: 3px;
          color: #D8B878;
          text-shadow: 0 2px 10px rgba(0, 0, 0, 0.85);
        }
        .header-tagline {
          font-size: ${isPortrait ? 16 : 14}px;
          font-weight: 500;
          letter-spacing: 2px;
          color: rgba(245, 242, 234, 0.85);
          text-shadow: 0 2px 8px rgba(0, 0, 0, 0.85);
        }
        .progress-track {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 4px;
          background: rgba(245, 242, 234, 0.10);
        }
        #brand-chrome-progress {
          display: block;
          width: 100%;
          height: 100%;
          transform-origin: left center;
          transform: scaleX(0);
          background: linear-gradient(90deg, #2F80ED 0%, #D8B878 100%);
        }`;

    const bodyHtml = `
        <div class="header-lockup">
          ${hasLogo ? `<img class="logo-mark" src="assets/brand/logo.jpg" alt="brand" />` : ""}
          <span class="header-divider"></span>
          <div class="header-text">
            <div class="header-brand">${escapeHtml(brand.brandName)}</div>
            <div class="header-tagline">${escapeHtml(tagline || brand.tagline)}</div>
          </div>
        </div>
        <div class="progress-track">
          <div id="${compId}-progress"></div>
        </div>`;

    const scriptJs = `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        tl.fromTo(
          "#${compId}-progress",
          { scaleX: 0 },
          { scaleX: 1, duration: ${totalDuration}, ease: "none" },
          0
        );
        window.__timelines["${compId}"] = tl;`;

    return wrapSubComposition({ id: compId, width, height, duration: totalDuration, styleCss, bodyHtml, scriptJs });
  }

  // Default comic mode chrome
  const styleCss = `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          pointer-events: none;
          font-family: ${FONT_FAMILY};
          color: ${brand.colors.text};
        }
        .disclaimer {
          position: absolute;
          top: 26px;
          left: 36px;
          font-size: 24px;
          font-weight: 600;
          color: rgba(244, 242, 236, 0.94);
          -webkit-text-stroke: 1.5px #07162e;
          paint-order: stroke fill;
          text-shadow: 0 2px 6px rgba(0, 0, 0, 0.85);
        }
        .brand-pill {
          position: absolute;
          top: 24px;
          right: 36px;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 18px;
          border-radius: 999px;
          background: rgba(7, 22, 46, 0.82);
          border: 1.5px solid rgba(214, 169, 74, 0.78);
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
        }
        .brand-dot {
          display: block;
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: ${brand.colors.accent};
          box-shadow: 0 0 10px ${brand.colors.accent};
        }
        .brand-name {
          font-size: 22px;
          font-weight: 700;
          letter-spacing: 1px;
          color: ${brand.colors.accent};
        }
        .progress-track {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 5px;
          background: rgba(244, 242, 236, 0.12);
        }
        #brand-chrome-progress {
          display: block;
          width: 100%;
          height: 100%;
          transform-origin: left center;
          transform: scaleX(0);
          background: linear-gradient(90deg, ${brand.colors.secondary} 0%, ${brand.colors.accent} 100%);
        }`;

  const bodyHtml = `
        <div class="disclaimer">${escapeHtml(brand.disclaimer)}</div>
        <div class="brand-pill">
          <span class="brand-dot"></span>
          <span class="brand-name">${escapeHtml(brand.brandName)}</span>
        </div>
        <div class="progress-track">
          <div id="${compId}-progress"></div>
        </div>`;

  const scriptJs = `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        tl.fromTo(
          "#${compId}-progress",
          { scaleX: 0 },
          { scaleX: 1, duration: ${totalDuration}, ease: "none" },
          0
        );
        window.__timelines["${compId}"] = tl;`;

  return wrapSubComposition({ id: compId, width, height, duration: totalDuration, styleCss, bodyHtml, scriptJs });
}

function buildCaptionsSubComp({ width, height, totalDuration, captionChunks, brand, styleMode }) {
  const compId = "captions-layer";
  const isCinematic = styleMode === "cinematic";
  const isPortrait = height > width;

  const bottomPx = isCinematic ? (isPortrait ? 235 : 68) : 58;
  const sidePadPx = isPortrait ? 96 : 120;
  const maxWidthPx = isPortrait ? 888 : 1680;
  const fontSizePx = isCinematic ? (isPortrait ? 44 : 50) : 56;

  const styleCss = isCinematic
    ? `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: visible;
          font-family: ${FONT_FAMILY};
        }
        .caption-line {
          position: absolute;
          left: 0;
          right: 0;
          bottom: ${bottomPx}px;
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 0 ${sidePadPx}px;
          opacity: 0;
          visibility: hidden;
          overflow: visible;
        }
        .caption-inner {
          max-width: ${maxWidthPx}px;
          text-align: center;
          font-size: ${fontSizePx}px;
          font-weight: 700;
          line-height: 1.35;
          letter-spacing: 1px;
          color: #F5F2EA;
          -webkit-text-stroke: 1.5px #0B0F17;
          paint-order: stroke fill;
          text-shadow: 0 3px 12px rgba(0, 0, 0, 0.88);
          overflow: visible;
        }
        .caption-inner .hl {
          display: inline-block;
          margin: 0 2px;
          color: #D8B878;
          font-weight: 900;
          -webkit-text-stroke: 1.5px #0B0F17;
          paint-order: stroke fill;
        }`
    : `
        * { box-sizing: border-box; }
        #root {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: visible;
          font-family: ${FONT_FAMILY};
        }
        .caption-line {
          position: absolute;
          left: 0;
          right: 0;
          bottom: ${bottomPx}px;
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 0 ${sidePadPx}px;
          opacity: 0;
          visibility: hidden;
          overflow: visible;
        }
        .caption-inner {
          max-width: ${maxWidthPx}px;
          text-align: center;
          font-size: ${fontSizePx}px;
          font-weight: 800;
          line-height: 1.28;
          letter-spacing: 1px;
          color: ${brand.colors.text};
          -webkit-text-stroke: 4px #07162e;
          paint-order: stroke fill;
          text-shadow:
            0 4px 0 #000000,
            0 8px 20px rgba(0, 0, 0, 0.85);
          overflow: visible;
        }
        .caption-inner .hl {
          display: inline-block;
          margin: 0 4px;
          color: ${brand.colors.highlightText};
          font-weight: 900;
          -webkit-text-stroke: 4.5px #07162e;
          paint-order: stroke fill;
          text-shadow:
            0 4px 0 #7c2d12,
            0 0 22px rgba(255, 212, 71, 0.45);
          transform-origin: center center;
        }`;

  const bodyHtml = captionChunks
    .map(
      (c) => `
        <div id="${c.id}" class="caption-line">
          <div class="caption-inner">${c.html}</div>
        </div>`
    )
    .join("\n");

  const metaJson = JSON.stringify(
    captionChunks.map((c) => ({ id: c.id, start: c.start, end: c.end }))
  );

  const scriptJs = isCinematic
    ? `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        const CAPTIONS = ${metaJson};
        CAPTIONS.forEach(function (cap) {
          const el = document.getElementById(cap.id);
          if (!el) return;
          const dur = Math.max(0.2, cap.end - cap.start);
          const inDur = Math.min(0.18, dur * 0.28);
          const outDur = Math.min(0.12, dur * 0.22);

          tl.set(el, { visibility: "visible" }, cap.start);
          tl.fromTo(
            el,
            { opacity: 0, y: 6 },
            { opacity: 1, y: 0, duration: inDur, ease: "power2.out" },
            cap.start
          );
          tl.to(el, { opacity: 0, duration: outDur, ease: "power1.in" }, cap.end - outDur);
          tl.set(el, { opacity: 0, visibility: "hidden" }, cap.end);
        });
        window.__timelines["${compId}"] = tl;`
    : `
        window.__timelines = window.__timelines || {};
        const tl = gsap.timeline({ paused: true });
        const CAPTIONS = ${metaJson};
        CAPTIONS.forEach(function (cap) {
          const el = document.getElementById(cap.id);
          if (!el) return;
          const dur = Math.max(0.2, cap.end - cap.start);
          const exitDur = Math.min(0.08, dur * 0.25);

          tl.set(el, { visibility: "visible" }, cap.start);
          tl.fromTo(
            el,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: Math.min(0.11, dur * 0.3), ease: "power2.out" },
            cap.start
          );

          const hls = el.querySelectorAll(".hl");
          if (hls.length > 0) {
            tl.fromTo(
              hls,
              { scale: 1.0 },
              { scale: 1.18, duration: 0.16, stagger: 0.06, ease: "back.out(1.8)" },
              cap.start + 0.04
            );
          }

          tl.to(el, { opacity: 0, duration: exitDur, ease: "power1.in" }, cap.end - exitDur);
          tl.set(el, { opacity: 0, visibility: "hidden" }, cap.end);
        });
        window.__timelines["${compId}"] = tl;`;

  return wrapSubComposition({ id: compId, width, height, duration: totalDuration, styleCss, bodyHtml, scriptJs });
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.episode || !args.brand || !args.tts || !args.out) {
    console.error(
      "Usage: node build_composition.mjs --episode <episode.json> --brand <brand.json> --tts <tts_meta.json> --out <hf-project-dir>"
    );
    process.exit(1);
  }

  const episodePath = path.resolve(args.episode);
  const episodeDir = path.dirname(episodePath);
  const brand = JSON.parse(fs.readFileSync(path.resolve(args.brand), "utf8"));
  const episode = JSON.parse(fs.readFileSync(episodePath, "utf8"));
  const tts = JSON.parse(fs.readFileSync(path.resolve(args.tts), "utf8"));

  const styleMode = episode.styleMode || "comic";
  const isCinematic = styleMode === "cinematic";

  const outDir = path.resolve(args.out);
  const compDir = path.join(outDir, "compositions");
  const outAssets = path.join(outDir, "assets");
  const outImgDir = path.join(outAssets, "images");
  const outAudioDir = path.join(outAssets, "audio");
  const outSfxDir = path.join(outAssets, "sfx");
  const outBrandDir = path.join(outAssets, "brand");

  fs.rmSync(compDir, { recursive: true, force: true });
  fs.mkdirSync(compDir, { recursive: true });
  fs.mkdirSync(outImgDir, { recursive: true });
  fs.mkdirSync(outAudioDir, { recursive: true });
  fs.mkdirSync(outSfxDir, { recursive: true });

  copyIfExists(tts.narrationPath, path.join(outAudioDir, "narration.wav"));
  const bgmSrc = path.join(episodeDir, "assets", "audio", "bgm.wav");
  const hasBgm = copyIfExists(bgmSrc, path.join(outAudioDir, "bgm.wav"));
  const bgmVolume = episode.bgm?.volume ?? brand.audio.bgmVolume;

  let hasLogo = false;
  if (episode.brandLogo) {
    const logoSrc = path.isAbsolute(episode.brandLogo)
      ? episode.brandLogo
      : path.resolve(episodeDir, episode.brandLogo);
    hasLogo = copyIfExists(logoSrc, path.join(outBrandDir, "logo.jpg"));
  }

  const skillSfxRoot = "/Users/rongxianpang/.agents/skills/hyperframes-media/assets/sfx";
  const sfxManifest = fs.existsSync(path.join(skillSfxRoot, "manifest.json"))
    ? JSON.parse(fs.readFileSync(path.join(skillSfxRoot, "manifest.json"), "utf8"))
    : {};
  const sfxDurations = {};
  for (const info of Object.values(sfxManifest)) {
    if (info && info.file && info.duration) {
      sfxDurations[info.file] = Number(info.duration);
    }
  }
  const sfxNames = ["impact-bass-1.mp3", "whoosh-cinematic.mp3", "whoosh-short.mp3", "pop.mp3", "chime.mp3"];
  const availableSfx = new Set();
  for (const name of sfxNames) {
    if (copyIfExists(path.join(skillSfxRoot, name), path.join(outSfxDir, name))) {
      availableSfx.add(name);
    }
  }

  const totalDuration = Number(tts.totalDuration.toFixed(3));
  const width = episode.resolution?.width ?? brand.resolution?.width ?? 1920;
  const height = episode.resolution?.height ?? brand.resolution?.height ?? 1080;
  const isPortrait = height > width;
  const crossfade = isCinematic ? 0.42 : 0.28;
  const hookDuration = Number(Math.min(3.2, totalDuration * 0.35).toFixed(3));
  const closingCard = episode.closingCard || null;
  const closingDur = closingCard ? Number(Math.min(4.0, closingCard.duration || 2.5).toFixed(3)) : 0;
  const closingStart = closingDur > 0 ? Number(Math.max(0, totalDuration - closingDur).toFixed(3)) : 0;

  const sceneEntries = episode.scenes.map((scene, idx) => {
    const tScene = tts.scenes[idx];
    const imgName = scene.image;
    const srcImg = path.join(episodeDir, "assets", "images", imgName);
    const destImg = path.join(outImgDir, imgName);
    if (!copyIfExists(srcImg, destImg)) {
      throw new Error(`Missing scene image: ${srcImg}`);
    }
    const isLast = idx === episode.scenes.length - 1;
    const clipStart = idx === 0 ? 0 : Number(Math.max(0, tScene.start - crossfade).toFixed(3));
    const clipEnd = isLast ? totalDuration : Number(Math.min(totalDuration, tScene.end + 0.04).toFixed(3));
    const clipDur = Number((clipEnd - clipStart).toFixed(3));
    return {
      ...scene,
      start: tScene.start,
      end: tScene.end,
      duration: tScene.duration,
      lines: tScene.lines,
      clipStart,
      clipDur,
      trackIndex: (idx % 2) + 1,
    };
  });

  // 1. Write scene sub-compositions
  const sceneHosts = sceneEntries.map((sc, idx) => {
    const { compId, html } = buildSceneSubComp({
      sc,
      idx,
      width,
      height,
      clipDur: sc.clipDur,
      crossfade,
      brand,
      styleMode,
      isPortrait,
    });
    fs.writeFileSync(path.join(compDir, `${compId}.html`), html, "utf8");
    return `<div id="host-${compId}" data-composition-id="${compId}" data-composition-src="compositions/${compId}.html" data-start="${sc.clipStart}" data-duration="${sc.clipDur}" data-track-index="${sc.trackIndex}" data-width="${width}" data-height="${height}"></div>`;
  });

  // 2. Opening Hook (comic mode only; cinematic mode uses Scene 1 + Layer-1 hero subtitle immediately)
  let hookHostHtml = "";
  if (!isCinematic) {
    const hookHtml = buildOpeningHookSubComp({
      width,
      height,
      hookDuration,
      firstImage: sceneEntries[0].image,
      hookTitleLines: episode.hookTitleLines || [episode.title],
      brand,
    });
    fs.writeFileSync(path.join(compDir, "opening-hook.html"), hookHtml, "utf8");
    hookHostHtml = `<div id="host-opening-hook" data-composition-id="opening-hook" data-composition-src="compositions/opening-hook.html" data-start="0" data-duration="${hookDuration}" data-track-index="3" data-width="${width}" data-height="${height}"></div>`;
  }

  // 3. Closing Card (optional, cinematic mode)
  let closingHostHtml = "";
  if (closingCard && closingDur > 0) {
    const closingHtml = buildClosingCardSubComp({
      width,
      height,
      closingDur,
      closingCard,
      hasLogo,
      brand,
    });
    fs.writeFileSync(path.join(compDir, "closing-card.html"), closingHtml, "utf8");
    closingHostHtml = `<div id="host-closing-card" data-composition-id="closing-card" data-composition-src="compositions/closing-card.html" data-start="${closingStart}" data-duration="${closingDur}" data-track-index="3" data-width="${width}" data-height="${height}"></div>`;
  }

  // 4. Brand Chrome
  const chromeDuration = closingDur > 0 ? closingStart : totalDuration;
  const chromeHtml = buildBrandChromeSubComp({
    width,
    height,
    totalDuration: chromeDuration,
    brand,
    styleMode,
    hasLogo,
    tagline: episode.tagline,
  });
  fs.writeFileSync(path.join(compDir, "brand-chrome.html"), chromeHtml, "utf8");

  // 5. Bottom Synced Captions
  const captionChunks = [];
  let chunkCounter = 0;
  for (const sc of sceneEntries) {
    for (const line of sc.lines) {
      for (const ch of line.chunks) {
        const id = `captions-layer-cap-${String(chunkCounter).padStart(3, "0")}`;
        captionChunks.push({
          id,
          text: ch.text,
          start: ch.start,
          end: ch.end,
          html: renderHighlightedChunk(ch.text, line.highlights || [], "hl"),
        });
        chunkCounter++;
      }
    }
  }
  const captionsHtml = buildCaptionsSubComp({
    width,
    height,
    totalDuration,
    captionChunks,
    brand,
    styleMode,
  });
  fs.writeFileSync(path.join(compDir, "captions-layer.html"), captionsHtml, "utf8");

  // 6. Audio direct children of #root
  const sfxTags = [];
  if (!isCinematic && availableSfx.has("impact-bass-1.mp3")) {
    const hookSfxDur = Number(Math.min(sfxDurations["impact-bass-1.mp3"] || 2.12, totalDuration - 0.02).toFixed(3));
    sfxTags.push(
      `<audio id="sfx-hook-impact" src="assets/sfx/impact-bass-1.mp3" data-start="0.02" data-duration="${hookSfxDur}" data-track-index="12" data-volume="${brand.audio.sfxVolume}"></audio>`
    );
  }
  sceneEntries.forEach((sc, idx) => {
    if (idx === 0) return;
    if (isCinematic && !sc.sfx) return; // In cinematic mode, only play explicit restrained SFX
    const sfxFile = sc.sfx || (idx === sceneEntries.length - 1 ? "chime.mp3" : "whoosh-short.mp3");
    if (availableSfx.has(sfxFile)) {
      const sfxTrack = 13 + (idx % 2);
      const sfxStart = Number(Math.max(0, sc.start - 0.12).toFixed(3));
      const intrinsicDur = sfxDurations[sfxFile] || 1.0;
      const sfxDur = Number(Math.min(intrinsicDur, totalDuration - sfxStart).toFixed(3));
      if (sfxDur > 0.2) {
        const vol = isCinematic ? 0.14 : Number((brand.audio.sfxVolume * 0.7).toFixed(2));
        sfxTags.push(
          `<audio id="sfx-${sc.id}" src="assets/sfx/${sfxFile}" data-start="${sfxStart}" data-duration="${sfxDur}" data-track-index="${sfxTrack}" data-volume="${vol}"></audio>`
        );
      }
    }
  });

  // 7. Write lean top-level index.html
  const indexHtml = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <title>${escapeHtml(episode.title)} - ${escapeHtml(brand.brandName)}</title>
    <link rel="stylesheet" href="${FONT_CDN}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      html,
      body {
        margin: 0;
        padding: 0;
        width: ${width}px;
        height: ${height}px;
        overflow: hidden;
        background: ${brand.colors.background};
        font-family: ${FONT_FAMILY};
      }
      #root {
        position: relative;
        width: ${width}px;
        height: ${height}px;
        overflow: hidden;
      }
      [data-composition-id="main"] > div[data-composition-src] {
        position: absolute;
        inset: 0;
      }
      .clip {
        position: absolute;
        inset: 0;
      }
      #base-bg {
        background: ${brand.colors.primary};
      }
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-width="${width}"
      data-height="${height}"
      data-duration="${totalDuration}"
    >
      <div id="base-bg" class="clip" data-start="0" data-duration="${totalDuration}" data-track-index="0"></div>

      ${sceneHosts.join("\n      ")}

      ${hookHostHtml}
      ${closingHostHtml}
      <div id="host-brand-chrome" data-composition-id="brand-chrome" data-composition-src="compositions/brand-chrome.html" data-start="0" data-duration="${chromeDuration}" data-track-index="4" data-width="${width}" data-height="${height}"></div>
      <div id="host-captions-layer" data-composition-id="captions-layer" data-composition-src="compositions/captions-layer.html" data-start="0" data-duration="${totalDuration}" data-track-index="5" data-width="${width}" data-height="${height}"></div>

      <audio id="narration-audio" src="assets/audio/narration.wav" data-start="0" data-duration="${totalDuration}" data-track-index="10" data-volume="${brand.audio.narrationVolume}"></audio>
      ${
        hasBgm
          ? `<audio id="bgm-audio" src="assets/audio/bgm.wav" data-start="0" data-duration="${totalDuration}" data-track-index="11" data-volume="${bgmVolume}"></audio>`
          : ""
      }
      ${sfxTags.join("\n      ")}
    </div>

    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;

  fs.writeFileSync(path.join(outDir, "index.html"), indexHtml, "utf8");
  console.log(`Built modular HyperFrames composition (${styleMode}, ${width}x${height}): ${path.join(outDir, "index.html")}`);
  console.log(`Duration: ${totalDuration}s | Scenes: ${sceneEntries.length} | Captions: ${captionChunks.length}`);
}

main();
