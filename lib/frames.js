'use strict';

const { escapeHtml, hasCjk } = require('./text');

const FONT_LINKS = `
<link rel="stylesheet" href="/vendor/outfit/latin-400.css">
<link rel="stylesheet" href="/vendor/outfit/latin-700.css">
<link rel="stylesheet" href="/vendor/noto/chinese-simplified-400.css">
<link rel="stylesheet" href="/vendor/noto/chinese-simplified-700.css">
`;

function safeHex(value, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(value || '') ? value : fallback;
}

function vars(story) {
  return [
    `--bg:${safeHex(story.bg, '#141210')}`,
    `--fg:${safeHex(story.fg, '#f4efe6')}`,
    `--accent:${safeHex(story.accent, '#e7c27a')}`,
    `--on:${safeHex(story.onAccent, '#141210')}`,
    `--muted:${safeHex(story.muted, '#c9c0b4')}`,
    `--photo:${safeHex(story.photoAccent, '#f2d48a')}`,
  ].join(';');
}

function cjkClass(parts) {
  return parts.some((part) => hasCjk(part)) ? 'cjk' : '';
}

function titleSize(text) {
  const length = [...String(text || '')].length;
  if (length <= 12) return 124;
  if (length <= 18) return 100;
  if (length <= 28) return 78;
  if (length <= 42) return 62;
  return 50;
}

function pointSize(text) {
  const length = [...String(text || '')].length;
  if (length <= 28) return 72;
  if (length <= 48) return 58;
  if (length <= 72) return 46;
  return 38;
}

function documentFor(body, story, transparent) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${FONT_LINKS}
<style>
  html, body { margin: 0; width: 1920px; height: 1080px; background: ${transparent ? 'transparent' : 'var(--bg)'}; }
  body { font-family: Outfit, "Noto Sans SC", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .stage { width: 1920px; height: 1080px; box-sizing: border-box; padding: 96px 120px 108px; display: flex; flex-direction: column; color: var(--fg); position: relative; overflow: hidden; background: var(--bg); }
  .inset { position: absolute; inset: 40px; border: 1px solid color-mix(in srgb, var(--fg) 18%, transparent); pointer-events: none; }
  .toprow { display: flex; justify-content: space-between; align-items: center; gap: 32px; }
  .kicker { margin: 0; font-size: 28px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--accent); }
  .cjk .kicker { letter-spacing: 0.08em; }
  .swatch { width: 36px; height: 36px; background: var(--accent); flex: none; }
  .grow { flex: 1; }
  h1 { margin: 0; font-weight: 700; line-height: 0.98; letter-spacing: -0.045em; max-width: 1600px; }
  .cjk h1 { letter-spacing: 0; line-height: 1.08; }
  .dek { margin: 28px 0 0; max-width: 1280px; font-size: 42px; line-height: 1.28; font-weight: 400; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .aud { margin: 22px 0 0; font-size: 28px; font-weight: 700; color: var(--accent); }
  .idx { margin: 0 0 18px; font-size: 28px; font-weight: 700; letter-spacing: 0.18em; color: var(--accent); }
  .stage.cta { background: var(--accent); color: var(--on); }
  .stage.cta .kicker { color: color-mix(in srgb, var(--on) 70%, transparent); }
  .stage.cta .inset { border-color: color-mix(in srgb, var(--on) 28%, transparent); }
  .stage.cta .swatch { background: var(--on); }
  .overlay { width: 1920px; height: 1080px; position: relative; color: white; overflow: hidden; }
  .scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,.42) 0%, rgba(0,0,0,0) 22%), linear-gradient(180deg, rgba(0,0,0,0) 58%, rgba(0,0,0,.78) 100%); }
  .top, .bottom { position: absolute; left: 88px; right: 88px; }
  .top { top: 64px; display: flex; justify-content: space-between; align-items: baseline; gap: 24px; font-size: 30px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
  .brand { max-width: 72%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { color: var(--photo); letter-spacing: 0.16em; flex: none; }
  .bottom { bottom: 80px; }
  .bar { width: 92px; height: 8px; background: var(--photo); margin-bottom: 22px; }
  h2 { margin: 0; font-weight: 700; line-height: 1.06; letter-spacing: -0.03em; max-width: 1500px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .cjk h2 { letter-spacing: 0; line-height: 1.16; }
</style>
</head>
<body style="${vars(story)}" class="${cjkClass([story.productName, story.oneLiner, ...(story.points || []), story.cta])}">
${body}
</body>
</html>`;
}

function renderFrame(name, story) {
  const product = escapeHtml(story.productName);
  const domain = escapeHtml(story.domain || '');
  const oneLiner = escapeHtml(story.oneLiner);
  const showLine = story.oneLiner && story.oneLiner.trim().toLowerCase() !== String(story.productName || '').trim().toLowerCase();
  const audience = story.audience ? `<p class="aud">${escapeHtml(story.audience)}</p>` : '';
  const cta = escapeHtml(story.cta);
  if (name === 'intro') {
    return documentFor(`
      <section class="stage intro">
        <div class="inset"></div>
        <div class="toprow"><p class="kicker">${domain}</p><div class="swatch"></div></div>
        <div class="grow"></div>
        <h1 style="font-size:${titleSize(story.productName)}px">${product}</h1>
        ${showLine ? `<p class="dek">${oneLiner}</p>` : ''}
        ${audience}
      </section>`, story, false);
  }
  if (name === 'cta') {
    return documentFor(`
      <section class="stage cta">
        <div class="inset"></div>
        <div class="toprow"><p class="kicker">${product}</p><div class="swatch"></div></div>
        <div class="grow"></div>
        <h1 style="font-size:${titleSize(story.cta)}px">${cta}</h1>
      </section>`, story, false);
  }
  const pointMatch = /^(?:point|overlay)-(\d)$/.exec(name);
  if (!pointMatch) return '';
  const index = Number(pointMatch[1]);
  const point = story.points[index] || story.oneLiner;
  const label = String(index + 1).padStart(2, '0');
  if (name.startsWith('point-')) {
    return documentFor(`
      <section class="stage point">
        <div class="inset"></div>
        <div class="toprow"><p class="kicker">${product}</p><div class="swatch"></div></div>
        <div class="grow"></div>
        <p class="idx">${label}</p>
        <h1 style="font-size:${pointSize(point)}px">${escapeHtml(point)}</h1>
      </section>`, story, false);
  }
  return documentFor(`
    <section class="overlay">
      <div class="scrim"></div>
      <div class="top"><span class="brand">${product}</span><span class="count">${label}</span></div>
      <div class="bottom">
        <div class="bar"></div>
        <h2 style="font-size:${pointSize(point)}px">${escapeHtml(point)}</h2>
      </div>
    </section>`, story, true);
}

module.exports = { renderFrame };
