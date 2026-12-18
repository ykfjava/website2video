'use strict';

const form = document.querySelector('#form');
const urlInput = document.querySelector('#url');
const go = document.querySelector('#go');
const alertBox = document.querySelector('#alert');
const live = document.querySelector('#live');
const progress = document.querySelector('#progress');
const result = document.querySelector('#result');
const elapsed = document.querySelector('#elapsed');
const queueNote = document.querySelector('#queue');
const warning = document.querySelector('#warning');
const player = document.querySelector('#player');
const poster = document.querySelector('#poster');
const caption = document.querySelector('#caption');
const meta = document.querySelector('#meta');
const steps = [...document.querySelectorAll('#steps li')];

const ORDER = ['queued', 'capture', 'write', 'design', 'render', 'done'];
let clock = 0;
let poll = 0;

function say(message) {
  live.textContent = message;
}

function showAlert(message) {
  alertBox.hidden = !message;
  alertBox.textContent = message || '';
}

function setBusy(busy) {
  go.disabled = busy;
  urlInput.disabled = busy;
  go.textContent = busy ? 'Working…' : 'Generate film';
}

function showSteps(step) {
  const current = ORDER.indexOf(step);
  for (const item of steps) {
    const index = ORDER.indexOf(item.dataset.step);
    if (current > index) item.dataset.state = 'done';
    else if (current === index) item.dataset.state = 'active';
    else delete item.dataset.state;
  }
}

function stopClock() {
  clearInterval(clock);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showAlert('');
  result.hidden = true;
  progress.hidden = false;
  queueNote.hidden = true;
  setBusy(true);
  stopClock();
  const started = Date.now();
  elapsed.textContent = '0s';
  clock = setInterval(() => {
    elapsed.textContent = `${Math.round((Date.now() - started) / 1000)}s`;
  }, 500);
  showSteps('queued');
  say('Starting');
  try {
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlInput.value }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not start the film.');
    await watch(data.id);
  } catch (error) {
    fail(error.message);
  }
});

async function watch(id) {
  clearTimeout(poll);
  const response = await fetch(`/api/jobs/${id}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Lost the film status.');
  showSteps(data.step);
  if (data.status === 'queued') {
    queueNote.hidden = false;
    queueNote.textContent = data.position > 1
      ? `Waiting. ${data.position - 1} film${data.position - 1 === 1 ? '' : 's'} ahead.`
      : 'Waiting for the current film to finish.';
    say(queueNote.textContent);
  } else {
    queueNote.hidden = true;
    const active = steps.find((item) => item.dataset.state === 'active');
    if (active) say(active.textContent);
  }
  if (data.status === 'done') return finish(data);
  if (data.status === 'error') throw new Error(data.error || 'The film failed.');
  poll = setTimeout(() => watch(id).catch((error) => fail(error.message)), 1000);
}

function finish(data) {
  stopClock();
  setBusy(false);
  progress.hidden = true;
  result.hidden = false;
  player.src = data.files.video;
  poster.src = data.files.poster;
  caption.textContent = data.caption;
  document.querySelector('#dl-video').href = data.files.video;
  document.querySelector('#dl-poster').href = data.files.poster;
  document.querySelector('#dl-caption').href = data.files.caption;
  warning.hidden = !data.warnings?.length;
  warning.textContent = (data.warnings || []).join(' ');
  player.onloadedmetadata = () => {
    meta.textContent = `${player.videoWidth}×${player.videoHeight} · ${player.duration.toFixed(1)}s`;
  };
  say('The film is ready.');
  result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function fail(message) {
  stopClock();
  clearTimeout(poll);
  setBusy(false);
  showAlert(message);
  say(message);
}

document.querySelector('#again').addEventListener('click', () => {
  result.hidden = true;
  player.removeAttribute('src');
  player.load();
  urlInput.focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

fetch('/api/health').then((response) => response.json()).then((health) => {
  if (!health.ffmpeg) showAlert('This server cannot render yet because ffmpeg is missing.');
}).catch(() => {});
