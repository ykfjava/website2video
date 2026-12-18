'use strict';

const {
  asString,
  brandFromTitle,
  clamp,
  hasCjk,
  limitSentences,
  sameText,
  sentence,
  uniqueStrings,
} = require('./text');
const { buildPalette } = require('./palette');

const SYSTEM = `You write the words for a 24-second launch film about an existing product website.
Use only facts present in the source. Do not invent features, customers, prices, or numbers.
If the source is thin, stay general and honest.
Write in the primary language of the source.
Return one JSON object and nothing else:
{
  "productName": "short name from the site",
  "oneLiner": "one sentence on what it is",
  "audience": "who it is for, very short, or empty",
  "points": ["three concrete beats", "each under 12 words", "from the page"],
  "cta": "under 6 words",
  "caption": "a social post of 2 or 3 sentences, no hashtag pile, no emoji",
  "music": "upbeat or driving or chill"
}
Choose upbeat for bright consumer products, driving for technical or ambitious ones, and chill for calm editorial products.`;

function pickName(capture) {
  if (capture.siteName && [...capture.siteName].length <= 40) return capture.siteName;
  const brand = brandFromTitle(capture.title);
  if (brand && [...brand].length <= 32 && !sameText(brand, capture.h1)) return brand;
  if (capture.h1 && [...capture.h1].length <= 22) return capture.h1;
  return brand || capture.domain || 'This product';
}

function usefulLine(line) {
  const text = String(line || '').trim();
  if ([...text].length < 18) return false;
  if (/skip to content|cookie policy|privacy policy|terms of use|code of conduct/i.test(text)) return false;
  if ((text.match(/Policy/g) || []).length >= 2) return false;
  return true;
}

function sentencesFrom(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?。！？])\s+/)
    .map((part) => part.trim())
    .filter((part) => {
      const length = [...part].length;
      return length >= 18 && length <= 160;
    });
}

function scriptOf(text) {
  if (hasCjk(text)) return 'cjk';
  if (/[\u0600-\u06ff]/.test(text)) return 'ar';
  if (/[\u0400-\u04ff]/.test(text)) return 'cyr';
  return 'latin';
}

function fallbackStory(capture) {
  const productName = clamp(pickName(capture), 48);
  const lead = sentencesFrom([capture.description, (capture.paragraphs || [])[0], capture.h1].filter(Boolean).join(' '));
  const later = sentencesFrom((capture.paragraphs || []).slice(1, 4).join(' '));
  const anchor = lead[0] || productName || capture.title || '';
  const sameScript = (line) => scriptOf(line) === scriptOf(anchor);
  const sentences = uniqueStrings([
    ...lead,
    ...(capture.h2s || []).filter(sameScript),
  ]).filter(usefulLine);
  if (sentences.length < 3) {
    sentences.push(...later.filter(sameScript).filter((line) => usefulLine(line) && !sentences.includes(line)));
  }
  if (!sentences.length) {
    sentences.push(...sentencesFrom(capture.bodyText).filter(sameScript).filter(usefulLine).slice(0, 3));
  }
  const slogan = capture.h1 && !sameText(capture.h1, productName) ? capture.h1 : '';
  const oneLiner = clamp(slogan || sentences.find((line) => !sameText(line, productName)) || productName, 140);
  const pool = uniqueStrings([
    ...sentences,
    oneLiner,
  ]).filter((line) => usefulLine(line) && !sameText(line, productName) && !sameText(line, oneLiner));
  const points = [];
  for (const line of pool) {
    if (points.length >= 3) break;
    if (points.some((point) => point.slice(0, 42) === line.slice(0, 42))) continue;
    points.push(clamp(line, 110));
  }
  while (points.length < 3) points.push(oneLiner);
  const extra = points.find((point) => point.slice(0, 42) !== oneLiner.slice(0, 42));
  const caption = limitSentences([sentence(oneLiner), extra ? sentence(extra) : ''].filter(Boolean).join(' '), 3);
  const ctaSource = (capture.ctas || []).find((text) => text && !/skip to content/i.test(text) && [...text].length <= 28);
  return {
    productName,
    oneLiner,
    audience: '',
    points,
    cta: clamp(ctaSource || 'See the product', 32),
    caption: caption || sentence(productName),
    music: 'upbeat',
    writer: 'fallback',
  };
}

function normalizeStory(raw, capture) {
  const base = fallbackStory(capture);
  const points = Array.isArray(raw.points) ? raw.points : [];
  const cleanedPoints = points.map(asString).map((point) => clamp(point, 110)).filter(Boolean);
  for (const point of base.points) {
    if (cleanedPoints.length >= 3) break;
    if (!cleanedPoints.some((item) => sameText(item, point))) cleanedPoints.push(point);
  }
  while (cleanedPoints.length < 3) cleanedPoints.push(base.oneLiner);
  const music = ['upbeat', 'driving', 'chill'].includes(raw.music) ? raw.music : 'upbeat';
  let audience = clamp(asString(raw.audience), 80);
  const oneLiner = clamp(asString(raw.oneLiner), 140) || base.oneLiner;
  if (sameText(audience, oneLiner) || sameText(audience, raw.productName)) audience = '';
  const caption = limitSentences(clamp(asString(raw.caption), 500), 4) || base.caption;
  return {
    productName: clamp(asString(raw.productName), 48) || base.productName,
    oneLiner,
    audience,
    points: cleanedPoints.slice(0, 3),
    cta: clamp(asString(raw.cta), 42) || base.cta,
    caption,
    music,
    writer: 'model',
  };
}

function parseModelJson(content) {
  let text = String(content || '').trim();
  if (Array.isArray(content)) {
    text = content.map((part) => part?.text || '').join('\n').trim();
  }
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('The model did not return JSON.');
  }
}

async function callModel(capture) {
  const model = process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';
  const body = {
    model,
    temperature: 0.4,
    max_tokens: 700,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: JSON.stringify({
          url: capture.finalUrl || capture.url,
          domain: capture.domain,
          siteName: capture.siteName,
          title: capture.title,
          description: capture.description,
          h1: capture.h1,
          h2: (capture.h2s || []).slice(0, 8),
          paragraphs: (capture.paragraphs || []).slice(0, 6),
          buttons: (capture.buttons || []).slice(0, 8),
          text: String(capture.bodyText || '').slice(0, 3500),
        }, null, 2),
      },
    ],
  };
  if (model.startsWith('openai/')) body.response_format = { type: 'json_object' };
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://localhost',
      'X-Title': 'website2video',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  const payload = await response.text();
  if (!response.ok) {
    throw new Error(`OpenRouter returned ${response.status}: ${payload.slice(0, 240)}`);
  }
  const data = JSON.parse(payload);
  const content = data.choices?.[0]?.message?.content;
  return normalizeStory(parseModelJson(content), capture);
}

async function writeStory(capture) {
  const palette = buildPalette(capture.colors);
  let story;
  let warning = capture.warning || '';
  if (!process.env.OPENROUTER_API_KEY) {
    story = fallbackStory(capture);
  } else {
    try {
      story = await callModel(capture);
    } catch (error) {
      console.error(`[copy] ${error.message}`);
      story = fallbackStory(capture);
      warning = [warning, 'The copy model was unavailable, so the film uses the site’s own words.'].filter(Boolean).join(' ');
    }
  }
  return {
    ...story,
    ...palette,
    domain: capture.domain || '',
    shotFiles: capture.shots || [],
    warning,
  };
}

module.exports = { writeStory, fallbackStory, normalizeStory, parseModelJson };
