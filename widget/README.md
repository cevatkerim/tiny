# A voice guide for an existing website

[Try Orbit on Cloudflare](https://tinyasr-orbit-guide.k-324.workers.dev/). It is a sample workspace with four separate pages. It imports the [widget module](https://tinyasr-orbit-guide.k-324.workers.dev/tiny-guide.js) just as another site would. All dashboard data is fictional.

## What to try

| Ask by voice or text | What happens after you choose **Show me** |
| --- | --- |
| “Where is my latest invoice?” | Billing opens and the guide outlines the latest Download button. Refresh to see the same highlight and conversation. |
| “Can I add a teammate?” | Team opens and highlights Invite member. Opening the form and adding a pending invite only changes this page. No emails go out. |
| “I need a usage report.” | Usage opens and highlights Export CSV. Choose a date range and download the sample data yourself. |

Open the purple launcher. Tap the microphone, wait for **Listening**, speak English and click **Stop** to submit. The model loads on first use, about 36 MB. **Listening to draft** includes silence after the mic starts. **Stop to reply** includes final transcription and any optional model request. The numbers are elapsed browser times, with device speed, network and voice all affecting the result. The ordinary text and task buttons work without speech support.

The built-in guide matches common terms and asks the visitor to pick a task when it is unsure. The settings gear in the Orbit demo offers optional AI matching. Use your own spending-limited OpenRouter key, select Jev 1.16, Mistral 5 Nano or GPT-4.1 Mini, then try “I need a copy for my accountant.” The browser checks the key at OpenRouter and sends only unmatched requests with the public task labels to the selected model. Provider fees can apply. Responses in this demo are written by the site owner. The model helps choose a destination. It cannot supply URLs, selectors, HTML or actions.

The browser forgets the key on navigation, refresh or **Disconnect**. Keep the key out of chat. The main transcription app has separate conversational and GPT Realtime controls.

## Embed the same widget

Mount the guide once after the page controls exist, on every participating page. This example uses a regular link destination served by the site owner. Put the module import in your own script if your content security policy restricts inline JavaScript.

```html
<!-- On the billing page, mark the existing control. -->
<button data-guide="download-invoice">Download</button>

<!-- Include from all pages. -->
<script type="module">
  import { mountGuide } from 'https://tinyasr-orbit-guide.k-324.workers.dev/tiny-guide.js';

  const guide = mountGuide({
    name: 'Site guide',
    scope: 'billing-demo',
    destinations: [{
      id: 'download-invoice',
      page: 'Billing',
      href: '/billing',
      label: 'Download my latest invoice',
      terms: ['invoice', 'invoices', 'receipt', 'billing'],
      intro: 'Your most recent invoice is in Billing. I can show you where to download it.',
      hint: 'Use Download in the first row.'
    }]
  });
</script>
```

- Use an origin-relative path and a unique, visible `data-guide` target per task. The widget checks the exact path and query string. It asks for a click before moving pages. It never clicks the highlighted control.
- The module uses a shadow root for styles and runs with the host site's privileges. For production, review and self-host a pinned copy of `dist/widget/tiny-guide.js` and the license notices. The demo URL can change. Keep host routes and permissions under your control.
- Serve over HTTPS or localhost. Allow the module origin, blob workers, AudioWorklet, WebAssembly and the widget's styles under the site's policies. See `worker.js` for the demo policy. The widget fetches integrity-checked TinyASR files from `dkaraush.github.io` with no credentials or referrer. Microphone audio stays on the device. Same-origin hosting of those assets is an option if you update `voice.js` and rebuild.
- For an existing help button call `guide.open()`. `guide.close()` stops the mic, `guide.clear()` clears history, and `guide.destroy()` removes the widget. On a shared device clear it at logout or account change and give each authenticated workspace a distinct, non-sensitive scope.
- Pass an optional async `resolve(text, { signal })` function returning an approved ID or null. Use an authenticated backend for owner-funded AI. The demo's personal-key dialog lives in `site/guide.js` and is separate from the importable widget. Never put a site-wide key in frontend code.

## Continuity and permissions

The demo saves up to 16 messages, the selected task, visibility and the highlight in the host tab's session storage. Records expire 30 minutes after the last save, checked when restored. The current conversation stays visible in an open page. The reset arrow clears the record. Any script on that origin can access it. Storage restrictions may prevent restoration.

A full navigation ends audio capture and any request in progress. Returning to the site restores text and an approved task if available. The visitor explicitly taps the mic again. A single-page app can keep the guide mounted in its app shell. For asynchronous routes, wait for the control to render before restoring a highlight.

For authenticated cross-device continuity, a Cloudflare Worker could exchange a first-party secure session cookie for an authorized short-lived record in a Durable Object or D1. Bind every read to the tenant and signed-in visitor. Save a bounded set of finalized turns, task ID, step, expiry and last acknowledged turn. Recheck permissions on each new page, deduplicate retries by turn ID and start a fresh model connection with only the needed context. Keep provider credentials in Worker secrets. No such backend, login or central chat store is active in this demo.

Good extensions include guiding a new admin through onboarding, locating a permission hidden under nested menus, and explaining a failed export. Provide labels and safe state from the host application, let [Jev](https://openrouter.ai/docs/api/reference/decisions) rank the approved choices, and use a conversational model when a task needs clarification. Keep writes behind explicit user confirmation and enforce authorization in the app.

## Build and test

From the repository root, run `npm ci`, `npm run build` and `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. Visit [the widget demo](http://127.0.0.1:4173/widget/). Run `npm test` and `npm run test:widget` in another terminal. Use `WIDGET_URL` to target the hosted demo. The browser test uses Chromium, a simulated microphone, the pinned local speech bytes and intercepted OpenRouter requests.

`npm run build:widget` builds the demo alone. The six public files go into `dist/widget/`. The standalone Cloudflare ES module in `dist/widget-worker.mjs` serves only those files. It has no provider secrets or model bindings. The separate recorder, its local bridge and the bundled portable app stay out of the Worker.
