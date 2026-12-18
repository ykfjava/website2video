'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { captureSite } = require('./capture');
const { writeStory } = require('./copy');
const { renderFrames } = require('./render');
const { composeFilm } = require('./compose');

const OUT = path.join(__dirname, '..', 'out');
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const JOB_TIMEOUT_MS = 8 * 60 * 1000;

const jobs = new Map();
const queue = [];
let active = false;

function sweep() {
  if (!fs.existsSync(OUT)) return;
  const now = Date.now();
  for (const name of fs.readdirSync(OUT)) {
    if (jobs.has(name)) continue;
    const dir = path.join(OUT, name);
    try {
      const stat = fs.statSync(dir);
      if (now - stat.mtimeMs > MAX_AGE_MS) fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore a file that disappears mid-scan.
    }
  }
}

function createJob(url) {
  const id = crypto.randomBytes(8).toString('hex');
  const dir = path.join(OUT, id);
  fs.mkdirSync(dir, { recursive: true });
  const job = {
    id,
    url,
    dir,
    status: 'queued',
    step: 'queued',
    error: '',
    warnings: [],
    captionText: '',
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  queue.push(job);
  pump();
  return job;
}

function publicJob(id) {
  const job = jobs.get(id);
  if (!job) return null;
  const position = job.status === 'queued'
    ? queue.findIndex((item) => item.id === job.id) + 1
    : 0;
  return {
    id: job.id,
    status: job.status,
    step: job.step,
    error: job.error,
    warnings: job.warnings,
    position,
    caption: job.status === 'done' ? job.captionText : '',
    files: job.status === 'done' ? {
      video: `/api/jobs/${job.id}/video.mp4`,
      poster: `/api/jobs/${job.id}/poster.png`,
      caption: `/api/jobs/${job.id}/caption.txt`,
    } : null,
  };
}

function outputFile(id, name) {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  if (!['video.mp4', 'poster.png', 'caption.txt'].includes(name)) return null;
  const file = path.join(OUT, id, name);
  return fs.existsSync(file) ? file : null;
}

async function execute(job, signal) {
  const started = Date.now();
  const mark = (step) => {
    job.step = step;
    console.log(`[${job.id}] ${step} +${Math.round((Date.now() - started) / 1000)}s`);
  };
  mark('capture');
  const captured = await captureSite(job.url, job.dir, signal);
  fs.writeFileSync(path.join(job.dir, 'capture.json'), JSON.stringify({
    ...captured,
    shots: captured.shots.map((file) => path.basename(file)),
  }, null, 2));
  mark('write');
  const story = await writeStory(captured);
  fs.writeFileSync(path.join(job.dir, 'story.json'), JSON.stringify({
    ...story,
    shotFiles: story.shotFiles.map((file) => path.basename(file)),
  }, null, 2));
  mark('design');
  await renderFrames(job, story, signal);
  mark('render');
  await composeFilm(job, story, signal);
  job.captionText = fs.readFileSync(path.join(job.dir, 'caption.txt'), 'utf8').trim();
  job.warnings = story.warning ? [story.warning] : [];
  job.status = 'done';
  job.step = 'done';
  console.log(`[${job.id}] done +${Math.round((Date.now() - started) / 1000)}s`);
}

async function runJob(job) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JOB_TIMEOUT_MS);
  try {
    await execute(job, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

function shortError(error) {
  const message = String(error?.message || 'The film failed.');
  if (/timed out after 8 minutes/i.test(message)) return 'Timed out after 8 minutes.';
  const line = message.split('\n').map((part) => part.trim()).filter(Boolean).slice(-2).join(' ');
  return line.slice(0, 400);
}

async function pump() {
  if (active || queue.length === 0) return;
  active = true;
  const job = queue.shift();
  job.status = 'running';
  try {
    await runJob(job);
  } catch (error) {
    job.status = 'error';
    job.step = 'error';
    job.error = shortError(error);
    console.error(`[${job.id}]`, error);
  } finally {
    active = false;
    setImmediate(pump);
  }
}

module.exports = { sweep, createJob, publicJob, outputFile };
