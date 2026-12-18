'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function bundled(name) {
  return path.join(__dirname, '..', 'tools', 'ffmpeg', 'bin', `${name}.exe`);
}

function tool(name) {
  const envKey = name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
  if (process.env[envKey] && fs.existsSync(process.env[envKey])) return process.env[envKey];
  const local = bundled(name);
  if (process.platform === 'win32' && fs.existsSync(local)) return local;
  return name;
}

function run(bin, args, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    const kill = () => {
      child.kill();
    };
    if (signal) {
      if (signal.aborted) {
        kill();
        reject(new Error('Timed out after 8 minutes.'));
        return;
      }
      signal.addEventListener('abort', kill, { once: true });
    }
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 200000) stderr = stderr.slice(-150000);
    });
    child.on('error', (error) => {
      if (signal) signal.removeEventListener('abort', kill);
      if (error.code === 'ENOENT') {
        reject(new Error(`${nameOf(bin)} is not available on this server.`));
        return;
      }
      reject(error);
    });
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', kill);
      if (signal?.aborted) {
        reject(new Error('Timed out after 8 minutes.'));
        return;
      }
      if (code !== 0) {
        reject(new Error(`${nameOf(bin)} failed (${code}): ${stderr.trim().slice(-1800)}`));
        return;
      }
      resolve(stderr);
    });
  });
}

function nameOf(bin) {
  return path.basename(bin).replace(/\.exe$/i, '');
}

function ffmpegAvailable() {
  return run(tool('ffmpeg'), ['-version']).then(() => true).catch(() => false);
}

module.exports = { tool, run, ffmpegAvailable };
