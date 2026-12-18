'use strict';

const path = require('path');
const express = require('express');
const { loadEnv, writerMode } = require('./lib/env');
const { normalizeUrl, assertPublicHttpUrl } = require('./lib/validate');
const { ffmpegAvailable } = require('./lib/bin');
const { sweep, createJob, publicJob, outputFile } = require('./lib/jobs');
const { renderFrame } = require('./lib/frames');
const { getState, setBaseUrl } = require('./lib/render');
const { closeBrowser } = require('./lib/capture');

loadEnv();
sweep();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

function loopback(req) {
  const address = req.socket.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address.endsWith('127.0.0.1');
}

app.get('/api/health', async (req, res) => {
  res.json({ ok: true, ffmpeg: await ffmpegAvailable(), writer: writerMode() });
});

app.post('/api/jobs', async (req, res) => {
  try {
    const href = await assertPublicHttpUrl(normalizeUrl(req.body && req.body.url));
    const job = createJob(href);
    res.status(202).json(publicJob(job.id));
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({
      error: status >= 500 ? 'Could not start the film.' : error.message,
    });
  }
});

app.get('/api/jobs/:id', (req, res) => {
  const job = publicJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'No film with that id.' });
  res.json(job);
});

function sendOutput(req, res, name) {
  const file = outputFile(req.params.id, name);
  if (!file) return res.status(404).end();
  res.sendFile(file, {
    headers: { 'Content-Disposition': `inline; filename="${name}"` },
  });
}

app.get('/api/jobs/:id/video.mp4', (req, res) => sendOutput(req, res, 'video.mp4'));
app.get('/api/jobs/:id/poster.png', (req, res) => sendOutput(req, res, 'poster.png'));
app.get('/api/jobs/:id/caption.txt', (req, res) => sendOutput(req, res, 'caption.txt'));

app.use('/vendor/outfit', express.static(path.dirname(require.resolve('@fontsource/outfit/package.json')), { maxAge: '1d' }));
app.use('/vendor/noto', express.static(path.dirname(require.resolve('@fontsource/noto-sans-sc/package.json')), { maxAge: '1d' }));

app.get('/frames/:id/:name', (req, res) => {
  if (!loopback(req)) return res.status(404).end();
  const story = getState(req.params.id);
  if (!story) return res.status(404).end();
  const html = renderFrame(req.params.name, story);
  if (!html) return res.status(404).end();
  res.type('html').send(html);
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  },
}));

app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Send the website URL as JSON.' });
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong.' });
});

const port = Number(process.env.PORT) || 8080;
setBaseUrl(`http://127.0.0.1:${port}`);
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`listening on ${server.address().port}`);
});

async function shutdown() {
  server.close();
  await closeBrowser();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (error) => {
  console.error('unhandled', error);
});
