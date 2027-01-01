# A voice command bar for an existing website

[Try the Orbit demo on Cloudflare](https://tinyasr-orbit-guide.k-324.workers.dev/). It imports the same [widget module](https://tinyasr-orbit-guide.k-324.workers.dev/tiny-guide.js) you can embed on a separate site. All dashboard data is fictional.

## Try it

Tap **Talk to Orbit** once, allow microphone access and speak English. The first use downloads about 36 MB. The bar measures bytes received, then verifies and starts the speech model. A wave reacts to the mic level, and the words above it update as you speak. Pause for about a second to finish or tap the checkmark. The X cancels the command.

| Try saying | Expected behavior |
| --- | --- |
| “Where is the reporting period?” | On Overview, the guide outlines the date selector. |
| “Show the last seven days of workflow activity.” | Orbit changes the reporting period and the widget highlights the heading. |
| “Where can I download my invoice?” | The widget follows Billing and highlights the latest invoice control. |
| “Download my latest invoice.” | Orbit starts a local download of a sample invoice. |
| “Invite a teammate.” | Orbit opens the invitation form. You choose whether to submit it. No emails go out. |
| “Export usage for the last 14 days.” | Orbit changes the reporting period and starts a sample CSV download. |

Tap the keyboard icon to type instead, see suggestions and check the last command's timing. **First draft** starts at microphone capture and includes any initial silence. The trash icon clears the session. A new command requires a new tap.

## Inspect timing and costs

[Open the command inspector](https://tinyasr-orbit-guide.k-324.workers.dev/?debug=1) or choose **Debug** on the right. Try a local voice command. Then use the inspector's gear to connect OpenRouter and choose **Jev → Mistral 5 Nano**. Try “I need a copy for my accountant.” Each command has its own cost, latency and outcome. The latest command opens automatically when you're at the top of the log.

### Tune the silence delay

1. Leave **Silence delay** at **920 ms** for the first recording. Say “Show the last seven days of workflow activity” and let the mic stop automatically.
2. Move the slider to **400 ms** and repeat. Try again with a natural pause after “seven days.” Compare the full transcript and the action, especially if Orbit stops before the last word.
3. Use the arrow keys to fine-tune by 40 ms from 120 to 2,000 ms. If words get cut off, increase the delay. **Reset** returns to 920 ms.

The value applies when you start the next recording. Each voice entry keeps the setting it used, even after you move the slider. The setting survives reloads in the same tab when session storage is available. Clearing the log leaves the setting alone.

### Read the timing breakdown

**Speech end → action** starts at the end of the last detected speech frame and ends after the widget invokes the action and positions the highlight. It measures the browser's work through the DOM update. It excludes screen painting, the start-up download and any subsequent work a site performs, such as completing a file transfer. A clarification is labeled as a result. Typed commands start at submission.

| Stage | What the time covers |
| --- | --- |
| Silence wait | From the estimated end of speech until recording stops. TinyASR must also have a nonempty draft that has been stable for 200 ms. That check overlaps the silence countdown, so a late draft can extend the wait. Soft speech or background sounds can affect the estimate. Manual stops and timeouts are labeled separately. If speech end is unknown, the timer starts at mic stop. |
| TinyASR finish | From the stop signal through the audio flush and receipt of the final transcription. The separate full-recording figure sums elapsed time inside TinyASR's decoding calls. That work overlaps speech, silence and finalization, so it is excluded from the sum of stages. |
| Jev, Mistral or GPT | Time for each model's sequential requests through reading the response, including network and provider latency. A second lookup after navigating contributes to the same command. |
| Page & widget | Remaining time, including local matching, navigation, UI updates, action dispatch and highlighting. |

Expand a request under a command to inspect its endpoint, JSON, submitted page labels, model choice, timing and reported token counts. The copy button copies the request JSON. Debug omits credentials, request headers and raw responses.

Command and session totals add the [OpenRouter charge](https://openrouter.ai/docs/cookbook/administration/usage-accounting) from each call's `usage.cost`, including fallback and follow-up calls. Missing prices are flagged. An asterisk on a command subtotal indicates that some charges are pending or unknown. Key checks appear separately. Local matching and transcription incur no OpenRouter charge.

The panel retains the latest 50 commands and key checks in memory, with totals across all calls in this page session. Closing the panel keeps logging. **Clear**, clearing the voice session, or reloading the document resets the log and totals.

Use `debug: true` on a test embed to enable the toggle, or `debug: { open: true }` to start with the panel open. It works with or without `personalKey`. The built-in OpenRouter integration reports requests automatically. The widget cannot infer charges for a custom backend. The inspector is disabled by default on external embeds. Only enable it where displaying command text and page labels is appropriate.

## Run entirely offline

After `npm ci`, run `npm run offline:widget`. Open the resulting `portable/Orbit-offline.html` in a recent browser and allow the mic. This single file includes the dashboard, TinyASR, its weights, local label matching, navigation, demo actions and the inspector. It has no provider settings or external requests. Commands that need semantic interpretation by Jev or Mistral may need more literal phrasing. Try “Show the last seven days of workflow activity.”

If browser policy restricts local files, run `python3 -m http.server 3000 --bind 127.0.0.1 --directory portable` and open [Orbit on localhost](http://127.0.0.1:3000/Orbit-offline.html). Run `npm run test:offline` to exercise the generated HTML under Chromium with network access disabled after loading.

## How the shared engine works

Trace a voice command through the same modules in the hosted and offline builds.

1. [Voice capture](voice.js) sends 40 ms frames to two places. The [TinyASR worker](../public/recognizer.js) turns the audio into words. The [pause detector](endpoint.js) tracks quiet frames and draft changes. When the pause and stability checks both pass, the worker finishes the transcript.
2. [The command handler](entry.js) sends the text to the [page locator](locate.js). It discovers candidate controls, ranks them locally and optionally asks the [online matcher](match.js) to select a candidate. The selected element is checked again on the current page before highlighting.
3. [The ledger](ledger.js) records the setting, timestamps and any provider calls. [The inspector](debug.js) shows which work happened after speech ended. The offline build runs these same steps with local matching only.

To experiment with silence detection without a microphone, run `node --test tests/endpoint.test.js`. The tests feed known sequences of speech and quiet frames to the detector.

## Would an extension help?

The embed works for site owners. An extension would let a visitor opt into guidance on a site they do not control. A separate Chrome Manifest V3 implementation could share the local speech engine and page ranking code.

- Use a toolbar click to grant [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) access and open a [side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel). Ask for microphone permission only on a mic click. Keep audio, diagnostics and any optional provider key inside the extension.
- Use an [isolated content script](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) for discovery and highlighting. Revalidate each target after page changes. Start with read-only guidance. Stop the mic when the tab changes or the panel closes.
- [Package the executable code](https://developer.chrome.com/docs/extensions/develop/migrate/improve-security), including worker scripts, worklets and WASM, with the extension. Test permissions and same-origin navigation in Chrome before adding AI matching. Require a new user gesture on a different origin.

The offline HTML is the local prototype. This repository does not yet include a browser extension.

## Embed without a page map

Place this on each participating page after the UI has rendered. Ordinary HTML navigation, headings, buttons and accessible labels are enough. No Orbit script, route list or custom attributes are needed.

```html
<script type="module">
  import { mountGuide } from 'https://tinyasr-orbit-guide.k-324.workers.dev/tiny-guide.js';

  const guide = mountGuide({
    name: 'Guide',
    scope: 'my-site',
    personalKey: true
  });
</script>
```

With `personalKey: true`, the gear opens the optional OpenRouter settings. For a test with a spending-limited personal key, choose **Jev → Mistral 5 Nano**. Try “I need a copy for my accountant.” On a site you operate, keep your provider key on a server and pass a `resolve` callback instead. Never include a shared key in the snippet. Without either option, text and speech use local matching.

For production, review and self-host a pinned copy of `tiny-guide.js` and the license notices. The demo URL can change. A script runs with the privileges of its host page. A shadow root isolates styles, not credentials. The host must allow HTTPS, blob workers, AudioWorklet, WebAssembly and the widget's styles under its policies. See `worker.js` for the demo policy.

## How navigation works

1. On a command, the widget finds up to 200 visible semantic controls and headings in the current document. It reads their accessible names, filters private and hidden regions, and ranks candidates. It scans again for each request so newly rendered controls can be found.
2. With AI enabled, the browser sends the command and up to 32 short, distinct labels to OpenRouter. The provider receives numbered choices, with no underlying DOM IDs, raw HTML, form values or destination URLs. [Jev](https://openrouter.ai/docs/api/reference/decisions) selects a label. In the combined mode, Mistral 5 Nano gets one attempt if Jev is uncertain, abstains or is temporarily unavailable. Direct Jev, Mistral and GPT-4.1 Mini modes are available too. Usage fees may apply.
3. The widget validates a returned choice against the live elements. Local word matching provides a fallback. It can follow one eligible same-origin link inside a navigation landmark and search the destination. An in-page transition can trigger a second round of matching, up to four provider requests per command in the combined mode. A full reload clears credentials and uses local matching to finish the lookup.
4. The widget scrolls to the result and outlines it. A model cannot supply executable code, a URL or a selector. Generic installations never invoke arbitrary buttons. The optional Orbit demo adapter in `site/actions.js` additionally checks the local command, page and actual control before changing a filter, opening a dialog or starting a sample download. Refreshing never replays those actions.

The widget cannot infer arbitrary unseen pages or reliably interpret every app. It searches the current document, without traversing iframes or shadow roots. Accessible labels matter. A generic app may expose navigation links that cause state changes. Exclude these from discovery. For high-sensitivity deployments, use the explicit `destinations` configuration to limit routes and targets rather than scanning the page.

## Site owner controls

- Exclude private and user-generated regions using `data-private` or `data-guide-ignore`. The built-in filters skip common sensitive fields, dialogs, disabled elements and hidden areas. Public-looking headings or labels may still contain private data. Review the labels before enabling AI.
- Pass `resolve(text, {choices, signal})` to call an authenticated backend. The server should validate and bound input, enforce per-user limits and return one of the proposed IDs or null. Use Worker secrets for service credentials. See `match.js` and `jev.js` for the provider calls.
- Pass a `perform(element, command)` adapter only for explicitly supported actions. It runs on a locally matched target. Validate the entire instruction and element. Keep external writes behind confirmation and enforce authorization in the app.
- If the page needs a fixed set of destinations, supply `destinations` with objects containing `id`, `page`, `href`, `label`, `terms` and `hint`, and mark each matching control with `data-guide="your-id"`. This disables DOM discovery.
- Bind an existing mic button to `guide.open()` inside a user gesture. `guide.close()` cancels recording, `guide.clear()` clears session history, and `guide.destroy()` removes the widget. Use a distinct, non-sensitive scope per tenant and clear it on sign-out.

## Privacy and continuity

The browser downloads integrity-checked TinyASR files from `dkaraush.github.io` with no credentials or referrer. Audio stays on the device. Text matching stays local until a resolver is connected. In the demo OpenRouter mode the browser checks the visitor's key directly at OpenRouter. The key stays in memory during same-document navigation. A full reload, leaving the page or choosing **Disconnect** forgets it.

Up to 16 messages and the last target are kept in the host tab's session storage. Records expire 30 minutes after the last save, checked on restoration. Same-origin scripts can read this storage. The bar shows the last command on demand. A refresh restores a highlight if the same control exists, always with the mic off. Restricted storage may prevent restoration.

For authenticated, cross-device continuity, a Cloudflare Worker could keep short-lived state in a Durable Object or D1, bound to the tenant and signed-in visitor. Recheck permissions on each page. The demo has no login or central transcript store.

## Build and verification

From the repository root, run `npm ci`, `npm run build` and `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. Visit [the local demo](http://127.0.0.1:4173/widget/). Run `npm test` and `npm run test:widget` in another terminal. Use `WIDGET_URL` to target the hosted demo. Tests cover a separate site without route configuration, a simulated microphone, speech recognition, action validation, restored highlights and mocked provider responses.

`npm run build:widget` builds the demo alone. The six public files go into `dist/widget/`. The standalone Cloudflare module in `dist/widget-worker.mjs` serves only those files. It contains no provider secrets or model bindings. The separate recorder and its local bridge stay out of the Worker.
