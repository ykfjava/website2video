'use strict';

function parseColor(input) {
  if (!input) return null;
  const value = String(input).trim().toLowerCase();
  if (!value || value === 'transparent' || value === 'inherit' || value === 'initial') return null;
  let match = value.match(/^#([0-9a-f]{3})$/);
  if (match) {
    const hex = match[1];
    return [0, 1, 2].map((index) => parseInt(hex[index] + hex[index], 16));
  }
  match = value.match(/^#([0-9a-f]{6})$/);
  if (match) {
    const hex = match[1];
    return [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
  }
  match = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/);
  if (!match) return null;
  if (match[4] != null) {
    const alpha = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
    if (alpha < 0.35) return null;
  }
  const rgb = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (rgb.some((channel) => Number.isNaN(channel))) return null;
  return rgb;
}

function hex(rgb) {
  return `#${rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`;
}

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb) {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

function saturation(rgb) {
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  if (max === 0) return 0;
  return (max - min) / 255;
}

function mix(a, b, amount) {
  return a.map((channelValue, index) => channelValue + (b[index] - channelValue) * amount);
}

function contrast(a, b) {
  const left = luminance(a);
  const right = luminance(b);
  const [hi, lo] = left > right ? [left, right] : [right, left];
  return (hi + 0.05) / (lo + 0.05);
}

function readableInk(rgb) {
  return luminance(rgb) > 0.42 ? [22, 21, 19] : [246, 242, 234];
}

function firstColor(values) {
  for (const value of values || []) {
    const rgb = parseColor(value);
    if (rgb) return rgb;
  }
  return null;
}

function accentScore(rgb) {
  const luma = luminance(rgb);
  if (luma < 0.03 || luma > 0.94) return -1;
  const sat = saturation(rgb);
  if (sat < 0.16) return -1;
  return sat + (1 - Math.abs(luma - 0.45));
}

function pickAccent(candidates) {
  let best = null;
  let bestScore = 0;
  for (const value of candidates || []) {
    const rgb = parseColor(value);
    if (!rgb) continue;
    const score = accentScore(rgb);
    if (score > bestScore) {
      best = rgb;
      bestScore = score;
    }
  }
  return best;
}

function buildPalette(colors = {}) {
  const theme = parseColor(colors.theme);
  const themeOk = theme && accentScore(theme) > 0;
  let accent = themeOk ? theme : pickAccent(colors.accents) || theme || [28, 25, 20];
  let bg = firstColor(colors.backgrounds) || [244, 241, 234];
  if (contrast(accent, bg) < 1.7) accent = readableInk(bg);
  const fg = readableInk(bg);
  const muted = mix(fg, bg, 0.38);
  const onAccent = readableInk(accent);
  let photoAccent = accent;
  if (luminance(photoAccent) < 0.62) photoAccent = mix(photoAccent, [255, 255, 255], 0.7);
  return {
    bg: hex(bg),
    fg: hex(fg),
    accent: hex(accent),
    onAccent: hex(onAccent),
    muted: hex(muted),
    photoAccent: hex(photoAccent),
  };
}

module.exports = { parseColor, buildPalette, luminance, contrast };
