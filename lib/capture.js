'use strict';

const fs = require('fs');
const path = require('path');
const { hostBlocked } = require('./validate');

const CAPTURE_BUDGET_MS = 45000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let browserPromise = null;

function loadChromium() {
  return require('playwright').chromium;
}

async function getBrowser() {
  if (browserPromise) {
    try {
      const existing = await browserPromise;
      if (existing.isConnected()) return existing;
    } catch {
      // Launch again below.
    }
    browserPromise = null;
  }
  const options = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  };
  const executablePath = chromiumExecutable();
  if (executablePath) options.executablePath = executablePath;
  browserPromise = loadChromium().launch(options);
  return browserPromise;
}

function chromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_PATH)) {
    return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  }
  if (process.platform !== 'win32') return '';
  const root = process.env.LOCALAPPDATA || '';
  const shell = path.join(root, 'ms-playwright', 'chromium_headless_shell-1148');
  const chrome = path.join(root, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe');
  if (!fs.existsSync(shell) && fs.existsSync(chrome)) return chrome;
  return '';
}

async function closeBrowser() {
  if (!browserPromise) return;
  const pending = browserPromise;
  browserPromise = null;
  try {
    const browser = await pending;
    await browser.close();
  } catch {
    // The process is already gone.
  }
}

function emptyCapture(url) {
  let domain = '';
  try {
    domain = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    domain = '';
  }
  return {
    url,
    finalUrl: url,
    domain,
    title: '',
    siteName: '',
    description: '',
    h1: '',
    h2s: [],
    paragraphs: [],
    buttons: [],
    bodyText: '',
    colors: { theme: '', backgrounds: [], accents: [] },
    shots: [],
    warning: '',
  };
}

function domainOf(url, fallback) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
    return parsed.hostname.replace(/^www\./, '') || fallback;
  } catch {
    return fallback;
  }
}

async function captureSite(url, dir, signal) {
  const result = emptyCapture(url);
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    userAgent: UA,
    locale: 'en-US',
    extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7' },
    ignoreHTTPSErrors: true,
  });
  let budget;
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
    page.setDefaultTimeout(15000);
    page.on('download', (download) => download.cancel().catch(() => {}));
    await page.route('**/*', (route) => {
      const request = route.request();
      if (request.resourceType() === 'media') return route.abort();
      let target;
      try {
        target = new URL(request.url());
      } catch {
        return route.abort();
      }
      if (target.protocol !== 'http:' && target.protocol !== 'https:') return route.abort();
      if (hostBlocked(target.hostname)) return route.abort();
      return route.continue();
    });

    let timedOut = false;
    budget = setTimeout(() => {
      timedOut = true;
      close();
    }, CAPTURE_BUDGET_MS);

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.evaluate(dismissCookies).catch(() => {});
    await page.waitForTimeout(400);
    await page.addStyleTag({
      content: 'html{scrollbar-width:none!important}::-webkit-scrollbar{width:0!important;height:0!important}',
    });

    const extracted = await page.evaluate(extractPage);
    Object.assign(result, extracted);
    result.finalUrl = page.url();
    result.domain = domainOf(result.finalUrl, result.domain);
    scrubBlockedPage(result);

    if (!result.warning) {
      await page.evaluate(() => window.scrollTo(0, 0));
      for (let index = 0; index < 3; index += 1) {
        if (index > 0) {
          const moved = await page.evaluate(async () => {
            const before = window.scrollY;
            window.scrollBy(0, Math.round(window.innerHeight * 0.92));
            await new Promise((resolve) => setTimeout(resolve, 350));
            return window.scrollY > before + 24;
          });
          if (!moved) break;
        }
        const file = path.join(dir, `shot-${index}.png`);
        await page.screenshot({ path: file, type: 'png', animations: 'disabled' });
        result.shots.push(file);
      }
    }
    if (timedOut) {
      result.warning = result.warning || 'The site was slow to load, so this film uses what arrived in time.';
    }
  } catch (error) {
    result.warning = result.warning || 'The site did not finish loading, so this film leans on its words.';
    console.error(`[capture] ${error.message}`);
  } finally {
    clearTimeout(budget);
    if (signal) signal.removeEventListener('abort', close);
    await close();
  }
  if (signal?.aborted) throw new Error('Timed out after 8 minutes.');
  return result;
}

function scrubBlockedPage(result) {
  const blob = `${result.title} ${result.h1} ${String(result.bodyText || '').slice(0, 400)}`;
  if (!/just a moment|checking your browser|attention required|cf-ray|enable javascript and cookies|access denied/i.test(blob)) {
    return;
  }
  result.shots = [];
  result.title = '';
  result.siteName = '';
  result.h1 = '';
  result.h2s = [];
  result.description = '';
  result.bodyText = '';
  result.buttons = [];
  result.warning = 'The site blocked the capture, so this film stays with its name.';
}

function dismissCookies() {
  const labels = /^(accept all|accept|agree|allow all|allow cookies|got it|i agree|i understand|ok|同意全部|同意|接受|允许|知道了|同意并继续)$/i;
  const nodes = document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]');
  for (const node of nodes) {
    const text = (node.innerText || node.value || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 32 || !labels.test(text)) continue;
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    node.click();
    return;
  }
}

function extractPage() {
  const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const textOf = (node) => clean(node && (node.innerText || node.textContent));
  const title = clean(document.title);
  const meta = (selector) => clean(document.querySelector(selector)?.content);
  const h1 = [...document.querySelectorAll('h1')].map(textOf).find((text) => text && text.length < 160) || '';
  const h2s = [...document.querySelectorAll('h2')].map(textOf).filter((text) => text && text.length < 160).slice(0, 8);
  const paragraphs = [...document.querySelectorAll('p')].map(textOf).filter((text) => text.length >= 20 && text.length <= 280).slice(0, 6);
  const seen = new Set();
  const buttons = [];
  const ctaCandidates = [];
  const accents = [];
  const seenColors = new Set();
  for (const node of document.querySelectorAll('a, button')) {
    const text = textOf(node);
    const key = text.toLowerCase();
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const childBg = node.firstElementChild ? getComputedStyle(node.firstElementChild).backgroundColor : '';
    const inView = box.top < window.innerHeight && box.bottom > 0 && box.width >= 72 && box.height >= 36;
    if (inView) {
      for (const color of [style.backgroundColor, childBg]) {
        if (!color || seenColors.has(color)) continue;
        seenColors.add(color);
        accents.push(color);
      }
      if (text && text.length >= 2 && text.length <= 32) {
        const bg = style.backgroundColor || '';
        const opaque = bg !== 'transparent' && !/rgba?\([^)]*,\s*0(?:\.0+)?\s*\)/.test(bg);
        ctaCandidates.push({ text, opaque, area: box.width * box.height });
      }
    }
    if (!text || text.length < 2 || text.length > 36 || seen.has(key)) continue;
    seen.add(key);
    if (buttons.length < 8) buttons.push(text);
  }
  ctaCandidates.sort((a, b) => Number(b.opaque) - Number(a.opaque) || b.area - a.area);
  const ctas = [];
  for (const item of ctaCandidates) {
    if (!ctas.includes(item.text)) ctas.push(item.text);
    if (ctas.length >= 4) break;
  }

  const backgrounds = [];
  const pushColor = (list, value) => {
    const color = clean(value);
    if (color && list.length < 8) list.push(color);
  };
  pushColor(backgrounds, getComputedStyle(document.body).backgroundColor);
  for (const node of document.querySelectorAll('header, main, section')) {
    pushColor(backgrounds, getComputedStyle(node).backgroundColor);
    if (backgrounds.length >= 6) break;
  }

  return {
    title,
    siteName: meta('meta[property="og:site_name"]'),
    description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
    h1,
    h2s,
    paragraphs,
    buttons,
    ctas,
    bodyText: clean(document.body?.innerText).slice(0, 4000),
    colors: {
      theme: meta('meta[name="theme-color"]'),
      backgrounds,
      accents,
    },
  };
}

module.exports = { captureSite, closeBrowser, getBrowser };
