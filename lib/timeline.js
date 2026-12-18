'use strict';

// Clip lengths include a little slack so each xfade offset stays inside its input.
// Offsets sit on the output timeline. The final encode trims the padded tail to 24s.
const FPS = 30;
const FADE = 0.4;
const DURATION = 24;
const OFFSETS = [4, 11, 18, 21.8];

const CLIPS = [
  { key: 'intro', frames: 138 },
  { key: 'beat1', frames: 228, point: 0 },
  { key: 'beat2', frames: 228, point: 1 },
  { key: 'beat3', frames: 132, point: 2 },
  { key: 'cta', frames: 78 },
];

module.exports = { FPS, FADE, DURATION, OFFSETS, CLIPS };
