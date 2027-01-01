# TinyASR Live

A browser transcription prototype with an optional, text-only conversational assistant. A complete language pack ships with the app, so you can test the actual recognizer without downloading weights separately.

## Chrome extension

Use [Tiny Assistant](extension/README.md) on a site without the widget. Enable the site from the toolbar, then speak or type into the floating bar. The side panel shows diagnostics and can be closed while you work. Both editions run speech recognition and MiniLM search locally. The [Kev edition](engine/jev-options.md) also packages an open-source decision model for offline inference. Both use the [shared engine](widget/README.md#how-the-shared-engine-works).

Try [Meridian news](https://tiny-guide-reading-room.k-324.workers.dev/) or [Meridian Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help). Enable **Search by meaning** to index pages you visit. On trusted sites, you can separately enable **Prefetch linked pages** to search inside unopened public pages. [Inspect action detection](https://tiny-guide-reading-room.k-324.workers.dev/checks) in **Debug → Prefetch → Actions**. [Read about safeguards and try example questions](extension/README.md#search-inside-unopened-pages).

## Embedded voice guide

[Try the Orbit dashboard](https://tinyasr-orbit-guide.k-324.workers.dev/) or read the [site owner integration guide](widget/README.md). The floating voice bar uses TinyASR, discovers controls from the visible page and can use Jev with Mistral 5 Nano for navigation. It remembers the last command and highlight across page loads in one tab.

[Inspect commands and costs](https://tinyasr-orbit-guide.k-324.workers.dev/?debug=1) to see the delay from speech end to action, including silence detection, TinyASR finalization, individual model calls and page work. To run the dashboard entirely offline, use `npm ci` and `npm run offline:widget`, then open `portable/Orbit-offline.html`. The [offline guide](widget/README.md#run-entirely-offline) includes browser requirements and tests.

## Try the recorder

Use Node.js 22.12+ or 24, a recent browser and localhost.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Choose **Try sample** for 15 seconds of English speech, or select a microphone and language and click **Start recording**. Purple words are drafts. Stop to finalize the text, then copy it or export it as plain text, SRT or WebVTT. Subtitle times are relative to the captured audio and exclude pauses. Copying or exporting during recording includes the current draft.

- The bundled pack covers **English, Russian and Ukrainian**. Select one per recording. The sample always uses English.
- History lives in the current tab's memory and disappears on reload. Opening a transcript and clearing it removes that entry. The app does not save microphone audio.
- Microphone access requires a secure context, typically HTTPS or localhost. This app needs AudioWorklet, WebAssembly SIMD and DecompressionStream. Let the browser use the microphone when prompted.
- For local use without Node, open the generated `portable/TinyASR.html` in a recent browser. If your browser restricts local files, serve that directory with `python3 -m http.server 3000 --bind 127.0.0.1 --directory portable` and open [TinyASR](http://127.0.0.1:3000/TinyASR.html). The portable version includes all speech assets. Its optional OpenRouter chat modes need an internet connection.

## Read the latency

- **First draft** estimates the delay between the start of the first word and the first visible draft. It uses the model's word timestamp and a 40 ms audio frame clock, excluding microphone setup, initial silence and manual pauses.
- **Stop to final** measures the time between stopping or reaching the end of the sample and receiving the final transcript.
- **First text** in the assistant panel measures the most recent request from submission to first visible text. The speaker also experiences the time TinyASR waits to finalize a turn, the short grouping interval and any pending requests. For an end-to-end comparison, repeat a short question, pause and wait for the assistant to answer before speaking again.

## Use an OpenRouter key

Click **Assistant**, select a model, enter your [OpenRouter key](https://openrouter.ai/settings/keys) and choose **Enable assistant**. The app checks the key against OpenRouter's key endpoint without generating a response. Use a personal key with a spending limit. Disable the assistant or reload the tab to forget the key. Credentials never enter the transcript, browser storage, logs, project files or URL.

| Model | Where the key and text go | Tools |
| --- | --- | --- |
| Mistral 5 Nano (default), GPT-5.4 Nano or GPT-4.1 Mini | The browser calls [OpenRouter streaming chat](https://openrouter.ai/docs/api_reference/streaming) directly with the new turn and up to five preceding exchanges. | The selected model can request local time and unit conversions in the browser. |
| GPT Realtime 2.1 mini · Alpha | The local Vite bridge receives the key in memory for that WebSocket session and connects to [OpenRouter Realtime](https://openrouter.ai/docs/guides/overview/multimodal/realtime). This requires Realtime alpha access in the Global region. | GPT can delegate time and conversion requests to Mistral 5 Nano via the same OpenRouter key. |

The Realtime option is available through the loopback server and forwarded preview. The static and portable builds support the three chat models. If an account lacks alpha access, select a chat model manually. The app never falls back to another paid model automatically.

The assistant only receives finalized text. Audio stays on the device. It groups commits received within 200 ms, flushes any remainder at stop, and ignores draft revisions. A long utterance may remain a draft until a pause or stop. Every recording or sample starts a new conversation. Moving to a different transcript or starting a new session cancels pending replies. Enabling the assistant also applies to the sample. Provider billing and data policies apply.

## Optional direct provider keys

To use GPT Realtime through OpenAI directly, add the following variables to the shell or an untracked `.env.local` at the project root. Keep these server credentials out of the frontend and never prefix them with `VITE_`.

```dotenv
OPENAI_API_KEY=
MISTRAL_API_KEY=
```

Restart Vite and choose **Assistant → GPT Realtime 2.1 mini · Server key**. The OpenAI key enables text-only [Realtime](https://developers.openai.com/api/docs/guides/realtime-conversations/) replies. Adding the Mistral key enables delegation. Try “What time is it in Tokyo?” or “How many kilometers are in twenty miles?”

For either Realtime route, the server verifies the local host, peer address and WebSocket origin. GPT can call `delegate_lookup` with a request up to 500 characters. This may include details from the conversation. The bridge sends that request to [Mistral 5 Nano](https://docs.mistral.ai/models/mistral-5-nano) for [function selection](https://docs.mistral.ai/inference/conversations/function-calling), validates the arguments and computes the result locally. Further calls are disabled for the follow-up. Delegation adds an extra model call and a GPT follow-up. Direct time and unit tools may be cheaper and faster.

This is a local prototype. Before offering a shared service, add authentication, usage limits per user, consent and retention rules, and session rollover. Realtime sessions currently last up to 30 minutes on OpenRouter and 60 minutes on OpenAI. If the assistant disconnects, local transcription continues.

## Speech pipeline and observations

The audio worklet downmixes through Web Audio and resamples to 16 kHz float PCM. It transfers 40 ms frames to the page for the level display and then to a dedicated worker. The worker loads [TinyASR](https://github.com/dkaraush/tinyasr) API version 10 and Silero VAD once. It creates a new speech session per recording. The faster relaxed SIMD runtime is preferred when supported, with baseline SIMD as a fallback. Single-threaded WASM avoids shared-memory deployment requirements. The recognizer uses low-CPU interim updates with the standard beam of four on final passes. The [event handling rules](https://github.com/dkaraush/tinyasr/blob/main/INTEGRATION.md) distinguish partial, committed and replacement words.

In one headless Chromium run on the Cloud CPU, the 15-second sample produced the first draft about 1.3 seconds after playback began and its first complete sentence around 6.2 seconds. Finishing took another 2.6 seconds after playback ended. All 34 words matched the script, with a trailing ellipsis. This is a short, clean synthetic sample, not a general accuracy or latency benchmark. Measure end-of-speech to first assistant token on target hardware before promising conversational latency. Neither provider was called during these tests.

## Build and verification

```sh
npm test
npm run portable
npm run test:browser
```

The build verifies the pinned binary hashes. `npm run build` emits a static site in `dist/` suitable for serving at an HTTPS origin root. `npm run portable` also emits the self-contained HTML. `npm run preview` serves the production frontend with the same optional localhost bridge. For automated tests set `CHROME_BIN` to a Chromium executable if it is not at `/usr/bin/chromium`. The browser test serves the portable file in isolation on loopback. It exercises the real model, a simulated microphone with recorded speech, pause/resume, denied permission, transcript exports and a simulated assistant connection. Unit tests cover provider protocols, tool validation, timing and subtitle formatting. To test the OpenRouter settings, run `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`, then `node tests/preview.js` in another terminal. It uses a simulated microphone and intercepts all OpenRouter requests.

## Sources and licenses

- The unmodified [WebAssembly builds](https://dkaraush.github.io/tinyasr/web/), [English/Russian/Ukrainian model](https://huggingface.co/TelegramMessenger/TinyASR) and voice detector were obtained from the upstream demo's `web/` and `models/` directories. Exact names and SHA-256 digests are in `scripts/check-assets.js`. TinyASR and its language pack use [Apache 2.0](public/licenses/tinyasr.txt). [Silero VAD](https://github.com/snakers4/silero-vad) uses the [MIT license](public/licenses/silero.txt).
- Inter uses the [SIL Open Font License](public/licenses/inter.txt). Lucide icons use [ISC and MIT licenses](public/licenses/lucide.txt). These notices are included in both builds.
- The English sample is original synthesized speech generated with Sound, trimmed to 15 seconds and converted to mono 16 kHz PCM. The transcript is computed live.
