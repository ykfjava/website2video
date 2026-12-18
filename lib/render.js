'use strict';

const path = require('path');
const { getBrowser } = require('./capture');
const { renderFrame } = require('./frames');

const states = new Map();
let baseUrl = 'http://127.0.0.1:8080';

function setBaseUrl(url) {
  baseUrl = url;
}

function setState(id, story) {
  states.set(id, story);
}

function getState(id) {
  return states.get(id) || null;
}

function clearState(id) {
  states.delete(id);
}

function frameList(story) {
  const names = ['intro', 'cta'];
  for (let index = 0; index < 3; index += 1) {
    names.push(story.shotFiles[index] ? `overlay-${index}` : `point-${index}`);
  }
  return names;
}

async function renderFrames(job, story, signal) {
  setState(job.id, story);
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const close = () => context.close().catch(() => {});
  if (signal) {
    if (signal.aborted) {
      await close();
      throw new Error('Timed out after 8 minutes.');
    }
    signal.addEventListener('abort', close, { once: true });
  }
  try {
    const page = await context.newPage();
    for (const name of frameList(story)) {
      if (signal?.aborted) throw new Error('Timed out after 8 minutes.');
      const html = renderFrame(name, story);
      if (!html) throw new Error(`Unknown frame ${name}.`);
      await page.goto(`${baseUrl}/frames/${job.id}/${name}`, { waitUntil: 'load', timeout: 20000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([
          document.fonts.load('400 42px Outfit'),
          document.fonts.load('700 72px Outfit'),
          document.fonts.load('400 42px "Noto Sans SC"'),
          document.fonts.load('700 72px "Noto Sans SC"'),
        ]);
      });
      await page.screenshot({
        path: path.join(job.dir, `${name}.png`),
        type: 'png',
        omitBackground: name.startsWith('overlay'),
      });
    }
  } finally {
    if (signal) signal.removeEventListener('abort', close);
    clearState(job.id);
    await close();
  }
}

module.exports = { setBaseUrl, setState, getState, clearState, renderFrames };
