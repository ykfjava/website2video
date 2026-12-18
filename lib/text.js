'use strict';

function clamp(value, max) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  const chars = [...clean];
  if (chars.length <= max) return clean;
  let cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  if (space > max * 0.55) cut = cut.slice(0, space);
  return `${cut.replace(/[\s,;:，、]+$/g, '')}…`;
}

function asString(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function hasCjk(value) {
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(String(value || ''));
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function sentence(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/[.!?。！？…]$/.test(text)) return text;
  return `${text}.`;
}

function limitSentences(value, count) {
  const parts = String(value || '').trim().split(/(?<=[.!?。！？])\s+/).filter(Boolean);
  if (parts.length <= count) return parts.join(' ').trim();
  return parts.slice(0, count).join(' ').trim();
}

function sameText(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function brandFromTitle(title) {
  const text = String(title || '').trim();
  if (!text) return '';
  const parts = text.split(/\s+[|\-–—:：]\s+/);
  if (parts.length > 1 && [...parts[0]].length <= 40) return parts[0].trim();
  return text;
}

module.exports = {
  clamp,
  asString,
  hasCjk,
  escapeHtml,
  sentence,
  limitSentences,
  sameText,
  uniqueStrings,
  brandFromTitle,
};
