# Notes

A URL goes in. The server reads the live page, writes a short story from what it actually says, and cuts a 24-second film. Resolution, duration, codec, and the audio track are produced by ffmpeg, so they do not depend on a video model finishing in time.

## Decisions

- No generative video. A queued video model can miss the 10-minute limit and still come back with the wrong length, unreadable type, or no audio. Screenshots of the real site carry the product’s look. The words come from the page.
- One fast text call on OpenRouter (`OPENROUTER_API_KEY`, model `OPENROUTER_MODEL`, default `openai/gpt-4o-mini`) returns the name, line, three beats, call to action, caption, and which of the three supplied tracks to use. If the key is missing or the call fails, the same fields are filled from the title, the first paragraph, and the main button. The film still finishes.
- Five fixed beats, crossfaded, trimmed to 24 seconds: name, three points over screenshots when they exist, then the site’s own button label. Missing screenshots become type cards in the same slots. Music is one of the loops in `assets/music/`, faded in and out.
- One Node process, one film at a time, files on local disk for six hours. Playwright and ffmpeg need a long-running machine with about 2 GB of RAM, not a short serverless function.
- Private and loopback URLs are refused before the browser opens.

The running app is https://w2v-koala.fly.dev/ — one always-on machine in Singapore, 2 GB RAM. `fly.toml` is the config.

## What I checked

- Locally, `https://example.com` and `https://nodejs.org`. Node.js came back as “Node.js / Run JavaScript Everywhere”, in the site’s green (`#417e38`), with the homepage in frame and “Get Node.js®” on the end card. The player reported 1920×1080 and 24.0s, and playback advanced.
- On the deployed app, pasted `https://example.com` and waited for the result. The page showed 1920×1080 · 24.0s, the real homepage in the player, the poster, the caption, and download links named `video.mp4`, `poster.png`, and `caption.txt`. Playback moved on its own (current time about 0.6s, not paused).
- The downloaded file is H.264 High, `yuv420p`, 1920×1080, 30 fps, AAC stereo 48 kHz, duration 00:00:24.00. The poster is a 1920×1080 PNG. The caption is the two sentences from the page.
- `http://127.0.0.1/secret` against the deployed API returns 400, “That address is not allowed.”
- A thin or blocked page still returns the three files. The page says so when the capture was incomplete.

## Limits

- `OPENROUTER_API_KEY` is not set on the host, so `/api/health` reports `writer: fallback` and the checked films use the page’s own sentences. Set it with `fly secrets set OPENROUTER_API_KEY=...` and the next film will use the model pass.
- A site that blocks headless browsers, or that is only a login wall, becomes a type film. The files still meet the spec.
- Strong color is taken from a large filled button when the page has one. Pages with no saturated color fall back to ink on a light field.

## Run locally

```
npm install
npx playwright install chromium
# optional: copy .env.example to .env and set OPENROUTER_API_KEY
npm start
```

Open the printed port, paste a public URL, then preview and download the three files. ffmpeg must be on `PATH`, or `FFMPEG_PATH` must point at it.

## Time

A little over an hour for the pipeline, the Node.js and example.com checks, and the Fly deploy.
