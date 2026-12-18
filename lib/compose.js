'use strict';

const fs = require('fs');
const path = require('path');
const { run, tool } = require('./bin');
const { CLIPS, DURATION, FADE, FPS, OFFSETS } = require('./timeline');

const MUSIC = {
  upbeat: 'upbeat-120bpm.wav',
  driving: 'driving-128bpm.wav',
  chill: 'chill-96bpm.wav',
};

function musicFile(kind) {
  const dir = path.join(__dirname, '..', 'assets', 'music');
  const preferred = path.join(dir, MUSIC[kind] || MUSIC.upbeat);
  if (fs.existsSync(preferred)) return preferred;
  const fallback = path.join(dir, MUSIC.upbeat);
  if (fs.existsSync(fallback)) return fallback;
  throw new Error('Music track is missing.');
}

function zoomFilter(frames, amount) {
  const last = Math.max(1, frames - 1);
  return [
    `zoompan=z='1+${amount}*on/${last}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1920x1080:fps=${FPS}`,
    'setsar=1',
  ].join(',');
}

async function fitCover(source, dest, signal) {
  await run(tool('ffmpeg'), [
    '-y',
    '-i', source,
    '-frames:v', '1',
    '-update', '1',
    '-vf', 'scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,setsar=1',
    dest,
  ], signal);
}

async function renderClip(clip, dest, signal) {
  const zoom = zoomFilter(clip.frames, clip.overlay ? 0.1 : 0.04);
  const args = ['-y', '-loop', '1', '-i', clip.image];
  let filter = `[0:v]${zoom}[bg]`;
  if (clip.overlay) {
    args.push('-loop', '1', '-i', clip.overlay);
    filter += `;[bg][1:v]overlay=0:0:format=auto:shortest=1,format=yuv420p[v]`;
  } else {
    filter += `;[bg]format=yuv420p[v]`;
  }
  args.push(
    '-filter_complex', filter,
    '-map', '[v]',
    '-an',
    '-frames:v', String(clip.frames),
    '-r', String(FPS),
    '-vsync', 'cfr',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    dest,
  );
  await run(tool('ffmpeg'), args, signal);
}

function xfadeFilter() {
  const parts = OFFSETS.map((offset, index) => {
    const left = index === 0 ? '[0:v]' : `[x${index}]`;
    const out = index === OFFSETS.length - 1 ? '[v]' : `[x${index + 1}]`;
    return `${left}[${index + 1}:v]xfade=transition=fade:duration=${FADE}:offset=${offset}${out}`;
  });
  parts.push(`[${CLIPS.length}:a]atrim=0:${DURATION},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.45,afade=t=out:st=22.6:d=1.4[a]`);
  return parts.join(';');
}

async function encodeFinal(segments, audio, dest, signal) {
  const args = ['-y'];
  for (const segment of segments) args.push('-i', segment);
  args.push(
    '-i', audio,
    '-filter_complex', xfadeFilter(),
    '-map', '[v]',
    '-map', '[a]',
    '-t', String(DURATION),
    '-r', String(FPS),
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-profile:v', 'high',
    '-level', '4.0',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ac', '2',
    '-ar', '48000',
    '-movflags', '+faststart',
    dest,
  );
  await run(tool('ffmpeg'), args, signal);
}

async function concatFinal(segments, audio, dest, signal) {
  const list = path.join(path.dirname(dest), 'concat.txt');
  const body = segments.map((file) => `file '${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
  fs.writeFileSync(list, body);
  const silent = path.join(path.dirname(dest), 'silent.mp4');
  await run(tool('ffmpeg'), [
    '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-r', String(FPS), silent,
  ], signal);
  await run(tool('ffmpeg'), [
    '-y', '-i', silent, '-i', audio,
    '-filter_complex', `[1:a]atrim=0:${DURATION},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.45,afade=t=out:st=22.6:d=1.4[a]`,
    '-map', '0:v', '-map', '[a]',
    '-t', String(DURATION),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000',
    '-movflags', '+faststart',
    dest,
  ], signal);
}

function parseProbe(stderr) {
  const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const duration = durationMatch
    ? (Number(durationMatch[1]) * 3600) + (Number(durationMatch[2]) * 60) + Number(durationMatch[3])
    : 0;
  const streams = [];
  for (const line of stderr.split(/\r?\n/)) {
    const kind = /Stream #\d+:\d+(?:\[[^\]]+\])?(?:\([^)]+\))?:\s*(Video|Audio):\s*([A-Za-z0-9_]+)/.exec(line);
    if (!kind) continue;
    const size = /(\d{2,5})x(\d{2,5})/.exec(line);
    streams.push({
      codec_type: kind[1].toLowerCase(),
      codec_name: kind[2].toLowerCase(),
      width: size ? Number(size[1]) : undefined,
      height: size ? Number(size[2]) : undefined,
      duration,
    });
  }
  return { streams, format: { duration } };
}

async function probe(file) {
  const stderr = await new Promise((resolve, reject) => {
    const { spawn } = require('child_process');
    const child = spawn(tool('ffmpeg'), ['-hide_banner', '-i', file], { windowsHide: true });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk.toString(); });
    child.on('error', reject);
    child.on('close', () => resolve(err));
  });
  const info = parseProbe(stderr);
  if (!info.streams.length) throw new Error(`Could not read the rendered file. ${stderr.trim().slice(-500)}`);
  return info;
}

function assertVideo(info) {
  const video = (info.streams || []).find((stream) => stream.codec_type === 'video');
  const audio = (info.streams || []).find((stream) => stream.codec_type === 'audio');
  if (!video || video.codec_name !== 'h264' || Number(video.width) !== 1920 || Number(video.height) !== 1080) {
    throw new Error(`Video is ${video?.codec_name || 'missing'} ${video?.width || '?'}×${video?.height || '?'}, expected H.264 1920×1080.`);
  }
  if (!audio) throw new Error('Video has no audio track.');
  const duration = Number(info.format?.duration || video.duration || 0);
  if (!(duration >= 20 && duration <= 30)) {
    throw new Error(`Video duration ${duration.toFixed(2)}s is outside 20–30 seconds.`);
  }
}

function assertPoster(info) {
  const video = (info.streams || []).find((stream) => stream.codec_type === 'video') || info.streams?.[0];
  if (!video || Number(video.width) !== 1920 || Number(video.height) !== 1080) {
    throw new Error(`Poster is ${video?.width || '?'}×${video?.height || '?'}, expected 1920×1080.`);
  }
}

async function composeFilm(job, story, signal) {
  const clips = [];
  for (const spec of CLIPS) {
    if (signal?.aborted) throw new Error('Timed out after 8 minutes.');
    const shot = spec.point == null ? null : story.shotFiles[spec.point];
    const clip = { frames: spec.frames, overlay: null, image: null };
    if (shot && fs.existsSync(shot)) {
      const fitted = path.join(job.dir, `${spec.key}-fit.png`);
      await fitCover(shot, fitted, signal);
      clip.image = fitted;
      clip.overlay = path.join(job.dir, `overlay-${spec.point}.png`);
    } else if (spec.key === 'intro') {
      clip.image = path.join(job.dir, 'intro.png');
    } else if (spec.key === 'cta') {
      clip.image = path.join(job.dir, 'cta.png');
    } else {
      clip.image = path.join(job.dir, `point-${spec.point}.png`);
    }
    if (!fs.existsSync(clip.image) || (clip.overlay && !fs.existsSync(clip.overlay))) {
      throw new Error(`A frame is missing for ${spec.key}.`);
    }
    const dest = path.join(job.dir, `${spec.key}.mp4`);
    await renderClip(clip, dest, signal);
    clips.push(dest);
  }

  const audio = musicFile(story.music);
  const video = path.join(job.dir, 'video.mp4');
  try {
    await encodeFinal(clips, audio, video, signal);
  } catch (error) {
    console.error(`[compose] crossfade failed, joining clips directly: ${error.message}`);
    await concatFinal(clips, audio, video, signal);
  }

  const poster = path.join(job.dir, 'poster.png');
  await run(tool('ffmpeg'), ['-y', '-i', video, '-ss', '6', '-frames:v', '1', '-update', '1', poster], signal);
  fs.writeFileSync(path.join(job.dir, 'caption.txt'), `${String(story.caption || '').trim()}\n`, 'utf8');

  assertVideo(await probe(video));
  assertPoster(await probe(poster));
  for (const extra of clips) fs.rmSync(extra, { force: true });
}

module.exports = { composeFilm };
