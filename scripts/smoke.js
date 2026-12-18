'use strict';

const { buildPalette } = require('../lib/palette');
const { fallbackStory, parseModelJson, normalizeStory } = require('../lib/copy');
const { normalizeUrl, assertPublicHttpUrl } = require('../lib/validate');

const capture = {
  url: 'https://example.com',
  domain: 'example.com',
  title: 'Example Domain',
  siteName: '',
  description: 'This domain is for use in illustrative examples.',
  h1: 'Example Domain',
  h2s: [],
  buttons: ['Learn more'],
  bodyText: 'This domain is for use in documentation examples.',
  colors: {
    theme: '#111111',
    backgrounds: ['rgb(255, 255, 255)'],
    accents: ['rgb(10, 80, 200)'],
  },
};

const story = fallbackStory(capture);
const palette = buildPalette(capture.colors);
if (!story.productName || story.points.length !== 3) throw new Error('fallback failed');
if (!palette.bg.startsWith('#')) throw new Error('palette failed');

const parsed = parseModelJson(`\`\`\`json
{"productName":"Acme","oneLiner":"Ships faster.","points":["One","Two"],"cta":"Start","caption":"Ships faster. Teams use it daily.","music":"driving"}
\`\`\``);
const normalized = normalizeStory(parsed, capture);
if (normalized.music !== 'driving' || normalized.points.length !== 3 || normalized.points[2] !== story.points[0] && !normalized.points[2]) {
  throw new Error(JSON.stringify(normalized));
}

Promise.all([
  assertPublicHttpUrl(normalizeUrl('https://example.com')),
  assertPublicHttpUrl(normalizeUrl('http://127.0.0.1')).then(
    () => { throw new Error('private host was allowed'); },
    (error) => {
      if (!/not allowed/i.test(error.message)) throw error;
    },
  ),
]).then(() => {
  console.log('ok', story.productName, palette.bg, palette.accent, normalized.music);
});
