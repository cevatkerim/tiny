# Tiny Assistant for websites

[Try the live Meridian demo](https://tiny-assistant-meridian.k-324.workers.dev/) or [embed the voice bar](#embed-without-a-page-map) on your own site. Both use the same JavaScript module.

## Try Meridian without an extension

Try “Find an article about electric cars” using the keyboard button or tap a suggestion. For English voice commands, choose **Talk to Tiny → Download & talk** to approve about 36 MB of TinyASR files and then allow microphone access. Choose **Open article** to follow a highlighted headline. In the [help center](https://tiny-assistant-meridian.k-324.workers.dev/help), try “Find print proofs.” [Inspect timing](https://tiny-assistant-meridian.k-324.workers.dev/?debug=1) to see TinyASR and matching time or adjust the silence delay.

Meridian runs locally in the browser with no provider key. Select **Try MiniLM and Kev** above the bar, or the chip icon in the bar. Choose a download and tap its example once it’s ready. The same commands work by voice or keyboard.

| On-device model | [Magazine](https://tiny-assistant-meridian.k-324.workers.dev/) | [Studio help](https://tiny-assistant-meridian.k-324.workers.dev/help) |
| --- | --- | --- |
| MiniLM · 24 MB | “Paying for teeth treatment” finds the dental insurance story. | “Working without internet” finds Offline editing. |
| Kev 0.6B · 359 MB | “I want to look up keywords” highlights Search. | “I want to change who has access” points to Roles and permissions. |

![Meridian’s model picker with both models ready and their example commands](../docs/images/meridian-models.png)

MiniLM and Kev share a 14 MB runtime. The picker includes it in the first download and shows only the size of missing files after that. Kev can take a while to start and needs more memory than its download size.

- **Saved in this browser** means the site can reuse the files. **Turn off** releases a model from memory. **Clear model downloads** turns off all three models in this tab and deletes the site’s cached TinyASR, MiniLM, Kev and runtime files.
- In the same tab, a refresh can restore enabled models from the cache. A new visit can use **Turn on** or **Use & talk** without a new download. The microphone always starts off.
- Tiny checks SHA-256 digests before each use. The [file cache](model-cache.js) stores large files in 32 MiB chunks in Cache Storage for the embedding origin. Browsers can evict data, block storage or run out of space. **Only in this tab** means the files may need another download on a later visit. Tiny asks again before replacing missing or damaged files.

If a voice command misses, [open the inspector](https://tiny-assistant-meridian.k-324.workers.dev/?debug=1) and compare the transcript with the example. Even a small wording change can make Kev abstain. Tap the example to test matching independently of speech recognition.

The idle bar slides away when you scroll, focus a field or interact with the page. Hover near the bottom center, tap the handle or press **Alt+Shift+S** to bring it back. The bar stays visible during voice input, typing in Tiny and matching. It respects reduced motion.

To run Meridian locally, use Node.js 24 and run the following from the repository root.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm run demo:widget
```

Open [Meridian on port 4175](http://127.0.0.1:4175/) and run `npm run test:meridian` in another terminal. The [embed script](../examples/meridian-bar.js) supplies sample commands to the real matcher. It supplies no target selectors or answers.

The same server also hosts [CMC Cinemas](http://127.0.0.1:4175/cinema/), a separate [WebMCP test for the browser extension](../examples/cinema/README.md). The cinema has no embedded bar.

## Try dashboard actions locally

From the repository root, run these commands with Node.js 24 and npm.

```sh
npm ci
npm run build:widget
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open [the local dashboard](http://127.0.0.1:4173/widget/), choose **Talk to Tiny**, approve **Download & talk** on first use and allow microphone access. Speak in English. Pause for about a second to finish or tap the checkmark. The X cancels the command.

![Tiny Assistant voice bar on the sample dashboard](../docs/images/widget.png)

| Try saying | Expected behavior |
| --- | --- |
| “Where is the reporting period?” | On Overview, the guide outlines the date selector. |
| “Show the last seven days of workflow activity.” | The reporting period changes and the widget highlights the heading. |
| “Where can I download my invoice?” | The widget follows Billing and highlights the latest invoice control. |
| “Download my latest invoice.” | The dashboard downloads a sample invoice. |
| “Invite a teammate.” | The invitation form opens. No emails go out. |
| “Export usage for the last 14 days.” | The dashboard changes the reporting period and downloads a sample CSV. |

Tap the keyboard icon to type instead, see suggestions and check the last command's timing. **First draft** starts at microphone capture and includes any initial silence. The trash icon clears the session. A new command requires a new tap.

## Inspect timing and costs

[Open the local command inspector](http://127.0.0.1:4173/widget/?debug=1) or choose **Debug** on the right. Try a local voice command. To compare it with a paid request, use the inspector's gear to connect OpenRouter and choose **Jev → Mistral 5 Nano**. Try “I need a copy for my accountant.” Each command has its own cost, latency and outcome.

### Tune the silence delay

1. Leave **Silence delay** at **920 ms** for the first recording. Say “Show the last seven days of workflow activity” and let the mic stop automatically.
2. Move the slider to **400 ms** and repeat. Try again with a natural pause after “seven days.” Check whether the transcript and action still reflect the full command.
3. Use the arrow keys to fine-tune by 40 ms from 120 to 2,000 ms. If words get cut off, increase the delay. **Reset** returns to 920 ms.

The value applies when you start the next recording. Each voice entry keeps the setting it used, even after you move the slider. The setting survives reloads in the same tab when session storage is available. Clearing the log leaves the setting alone.

### Read the timing breakdown

**Speech end → action** starts at the end of the last detected speech frame and ends after the widget invokes the action and positions the highlight. It measures the browser's work through the DOM update. It excludes screen painting, the start-up download and any subsequent work a site performs, such as completing a file transfer. A clarification is labeled as a result. Typed commands start at submission.

| Stage | What the time covers |
| --- | --- |
| Silence wait | From the estimated end of speech until recording stops. TinyASR must also have a nonempty draft that has been stable for 200 ms. That check overlaps the silence countdown, so a late draft can extend the wait. Soft speech or background sounds can affect the estimate. Manual stops and timeouts are labeled separately. If speech end is unknown, the timer starts at mic stop. |
| TinyASR finish | From the stop signal through the audio flush and receipt of the final transcription. The separate full-recording figure sums elapsed time inside TinyASR's decoding calls. That work overlaps speech, silence and finalization, so it is excluded from the sum of stages. |
| Wait for index | MiniLM encodes eligible page items on the first semantic search. It reuses unchanged entries for later searches. |
| MiniLM · on device | Embedding the query and comparing it with the page index. The command note reports the item count and top cosine similarity. |
| Kev · on device | Scoring the shortlisted labels. Expand **Kev shortlist** to see the choices. The top score is relative to that list and can change as the page changes. |
| Jev, Mistral or GPT | Time for each model's sequential requests through reading the response, including network and provider latency. A second lookup after navigating contributes to the same command. |
| Page & widget | Remaining time, including local matching, navigation, UI updates, action dispatch and highlighting. |

Expand a request under a command to inspect its endpoint, JSON, submitted page labels, model choice, timing and reported token counts. The copy button copies the request JSON. Debug omits credentials, request headers and raw responses.

Command and session totals add the [OpenRouter charge](https://openrouter.ai/docs/cookbook/administration/usage-accounting) from each call's `usage.cost`, including fallback and follow-up calls. Missing prices are flagged. An asterisk on a command subtotal indicates that some charges are pending or unknown. Key checks appear separately. Local matching and transcription incur no OpenRouter charge.

The panel retains the latest 50 commands and key checks in memory, with totals across all calls in this page session. Closing the panel keeps logging. **Clear**, clearing the voice session, or reloading the document resets the log and totals.

Use `debug: true` on a test embed to enable the toggle, or `debug: { open: true }` to start with the panel open. It works with or without `personalKey`. The built-in OpenRouter integration reports requests automatically. The widget cannot infer charges for a custom backend. The inspector is disabled by default on external embeds. Only enable it where displaying command text and page labels is appropriate.

## Run entirely offline

After `npm ci`, run `npm run offline:widget`. Open `portable/Tiny-Assistant-offline.html` in a recent browser and allow the mic. This single file includes the dashboard, TinyASR, its weights, local label matching, navigation, demo actions and the inspector. It has no provider settings or external requests. Try “Show the last seven days of workflow activity.”

If browser policy restricts local files, run `python3 -m http.server 3000 --bind 127.0.0.1 --directory portable` and open [the offline widget on localhost](http://127.0.0.1:3000/Tiny-Assistant-offline.html). Run `npm run test:offline` to exercise the generated HTML under Chromium with network access disabled after loading.

## How the shared engine works

The hosted widget, offline demo and [browser extension](../extension/README.md) share the same speech, selection and timing modules.

1. [Voice capture](../engine/voice.js) sends 40 ms frames to two places. The [TinyASR worker](../public/recognizer.js) turns the audio into words. The [pause detector](../engine/endpoint.js) tracks quiet frames and draft changes. When the pause and stability checks both pass, the worker finishes the transcript.
2. [The command handler](entry.js) sends the text to the [page locator](locate.js). It discovers candidate controls and ranks them locally. Depending on your settings, [MiniLM or Kev](local-models.js) can refine this choice in a worker, or the [online matcher](../engine/match.js) can select a candidate. The selected element is checked again on the current page before highlighting.
3. [The ledger](../engine/ledger.js) records the setting, timestamps and any provider calls. [The inspector](debug.js) shows which work happened after speech ended. The offline build runs these same steps with local matching only.

To experiment with silence detection without a microphone, run `node --test tests/endpoint.test.js`. The tests feed known sequences of speech and quiet frames to the detector.

## Use it on another site

The [browser extension](../extension/README.md) lets visitors opt in from the browser toolbar. It shares the engine and keeps a local map of visited pages. The embed below is for site owners.

## Embed without a page map

Run `npm ci` and `npm run build:widget`. Serve `dist/widget/tiny-guide.js` and `dist/widget/licenses.txt` from the root of your HTTPS site. Add this snippet after the page UI renders. Ordinary HTML navigation, headings, buttons and accessible labels are enough.

```html
<script type="module">
  import { mountGuide } from '/tiny-guide.js';

  const guide = mountGuide({
    name: 'Tiny',
    scope: 'my-site',
    personalKey: true
  });
</script>
```

With `personalKey: true`, the gear opens the optional OpenRouter settings. For a test with a spending-limited personal key, choose **Jev → Mistral 5 Nano**. Try “I need a copy for my accountant.” On a site you operate, keep your provider key on a server and pass a `resolve` callback instead. Never include a shared key in the snippet. Without either option, text and speech use local matching.

The widget runs with the privileges of its host page. Keep credentials on your server. The host must allow HTTPS, blob workers, AudioWorklet, WebAssembly and the widget's styles under its policies. See [the sample policy](worker.js).

## Offer on-device models

Install both sets of dependencies as in the Meridian walkthrough and run `npm run build:meridian`. From `dist/widget/`, serve `tiny-guide.js`, `tiny-models.js`, `ort-wasm-simd-threaded.mjs`, `licenses.txt` and `model-licenses.txt` on your site. Serve the JS and MJS files as JavaScript. Keep the model worker and runtime module together on the page’s origin.

```js
import { mountGuide } from '/tiny-guide.js';

const guide = mountGuide({
  name: 'Tiny',
  scope: 'my-site',
  localModels: true,
});
```

- The chip opens the model picker. To open it from your own button call `guide.showModels()`. To customize paths and prompts, replace `true` with `{ worker: '/assets/tiny-models.js', examples: { mini: 'Working without internet', kev: 'I want to change who has access' } }`.
- Both models start off. The first download fetches the pinned WASM runtime from jsDelivr and weights from Hugging Face. The worker verifies SHA-256 digests before use and stores verified files in Cache Storage when available. Model selections last for the tab. Reloading tries the cache first and asks before downloading missing weights again. See [Meridian’s CSP](../examples/meridian-widget.mjs) for worker, WASM and download permissions.
- MiniLM searches eligible visible titles, headings, links and nearby descriptions. It reuses unchanged embeddings in memory. It skips sensitive paths and pages with queries or fragments except the demo’s `?debug=1`. The [extension](../extension/README.md) adds a cross-page index and optional prefetch.
- Kev scores up to ten labels and can abstain. Model results only highlight live elements. With a local model ready, matching bypasses the remote resolver. Use the configuration above without a resolver or personal key to keep commands local even when models are off, unavailable or loading. The picker works with automatic page discovery. Explicit `destinations` use their own matching rules.
- Set `autoHide: false` to keep the bar on screen. This option also works without the model picker.

## How navigation works

1. On a command, the widget finds up to 200 visible semantic controls and headings plus up to 120 distinct article headlines in the current document. It reads their accessible names, filters private and hidden regions, and ranks candidates. It scans again for each request so newly rendered controls can be found. A topic request such as “Find a story about cars” can highlight a matching headline locally without a provider call. The widget never follows an article link automatically.
2. When you select OpenRouter and no local model is active, the browser can send the command and up to 32 short, distinct labels to OpenRouter. The provider receives numbered choices, with no underlying DOM IDs, raw HTML, form values or destination URLs. [Jev](https://openrouter.ai/docs/api/reference/decisions) selects a label. In the combined mode, Mistral 5 Nano gets one attempt if Jev is uncertain, abstains or is temporarily unavailable. Direct Jev, Mistral and GPT-4.1 Mini modes are available too. Usage fees may apply.
3. The widget validates a returned choice against the live elements. Local word matching provides a fallback. It can follow one eligible same-origin link inside a navigation landmark and search the destination. An in-page transition can trigger a second round of matching, up to four provider requests per command in the combined mode. A full reload clears credentials and uses local matching to finish the lookup.
4. The widget scrolls to the result and outlines it. A model cannot supply executable code, a URL or a selector. Generic installations never invoke arbitrary buttons. The [sample action adapter](site/actions.js) checks the local command, page and actual control before changing a filter, opening a dialog or starting a sample download. Refreshing never replays those actions.

The widget cannot infer arbitrary unseen pages or reliably interpret every app. It searches the current document, without traversing iframes or shadow roots. Accessible labels matter. A generic app may expose navigation links that cause state changes. Exclude these from discovery. For high-sensitivity deployments, use the explicit `destinations` configuration to limit routes and targets rather than scanning the page.

## Site owner controls

- Exclude private and user-generated regions using `data-private` or `data-guide-ignore`. The built-in filters skip common sensitive fields, dialogs, disabled elements and hidden areas. Public-looking headings or labels may still contain private data. Review the labels before enabling AI.
- Pass `resolve(text, {choices, signal})` to call an authenticated backend. The server should validate and bound input, enforce per-user limits and return one of the proposed IDs or null. Use Worker secrets for service credentials. See [match.js](../engine/match.js) and [jev.js](../engine/jev.js) for the provider calls.
- Pass a `perform(element, command)` adapter only for explicitly supported actions. It runs on a locally matched target. Validate the entire instruction and element. Keep external writes behind confirmation and enforce authorization in the app.
- If the page needs a fixed set of destinations, supply `destinations` with objects containing `id`, `page`, `href`, `label`, `terms` and `hint`, and mark each matching control with `data-guide="your-id"`. This disables DOM discovery.
- Bind an existing mic button to `guide.open()` inside a user gesture. This opens the picker first if speech is off. `guide.close()` cancels recording, `guide.clear()` clears session history, and `guide.destroy()` removes the widget. Use a distinct, non-sensitive scope per tenant and clear it on sign-out.

## Privacy and continuity

Only after **Download & talk**, the browser downloads integrity-checked TinyASR files from `dkaraush.github.io` with no credentials or referrer. Audio stays on the device. Text matching stays local until a resolver is connected. In the demo OpenRouter mode the browser checks the visitor's key directly at OpenRouter. The key stays in memory during same-document navigation. A full reload, leaving the page or choosing **Disconnect** forgets it.

Up to 16 messages and the last target are kept in the host tab's session storage. Records expire 30 minutes after the last save, checked on restoration. Same-origin scripts can read this storage. The bar shows the last command on demand. A refresh restores a highlight if the same control exists, always with the mic off. Restricted storage may prevent restoration.

For authenticated, cross-device continuity, a Cloudflare Worker could keep short-lived state in a Durable Object or D1, bound to the tenant and signed-in visitor. Recheck permissions on each page. The demo has no login or central transcript store.

## Build and verification

Start the [local dashboard](#try-dashboard-actions-locally), then run `npm test` and `npm run test:widget` in another terminal. Set `WIDGET_URL` to test your own deployment of the example. Tests cover a separate site without route configuration, a simulated microphone, speech recognition, action validation, restored highlights and mocked provider responses.

`npm run build:widget` builds the dashboard Worker at `dist/widget-worker.mjs`. `npm run build:meridian` adds the optional model files and builds the sample sites at `dist/meridian-widget.mjs`. Neither Worker contains model weights, provider secrets or the recorder bridge.

To exercise both models with the same pinned files as the extension, run `npm run package:kev`, `npm run build:meridian` and `npm run test:widget-models`. The test serves those files locally, checks the highlights and verifies cache reuse after a reload. Add `-- --screenshot` to the last command to refresh the model picker screenshot.

For Firefox and WebKit, install both engines with `npx playwright-core install firefox webkit` and run `npm run test:browsers` after building both packages. This test exercises the widget, real model workers, a simulated microphone and cache reuse on loopback. Firefox needs an audio backend. WebKit receives the fixture directly through the AudioWorklet. The test does not cover native Safari permission prompts.
