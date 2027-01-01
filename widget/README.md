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

Tap the keyboard icon to type instead, see suggestions and check the last command's timing. **First draft** starts at microphone capture and includes any initial silence. **Stop to result** starts when recognition begins finalizing and includes any lookup. It excludes the preceding pause. The trash icon clears the session. A new command requires a new tap.

## Inspect requests and costs

[Open the demo with Debug visible](https://tinyasr-orbit-guide.k-324.workers.dev/?debug=1) or choose **Debug** on the right. Select **Connect OpenRouter**, enter a personal key, and speak or type a command. Expand any request to inspect its endpoint, JSON, list of submitted page labels, model choice, timing and reported token counts. The copy button copies the request JSON. Debug omits credentials, request headers and raw responses.

The USD total adds the [OpenRouter charge](https://openrouter.ai/docs/cookbook/administration/usage-accounting) from each call's `usage.cost`, including fallback and follow-up calls. A missing price is flagged as unpriced and excluded from the subtotal. Key checks and local speech recognition do not count as model calls. The panel retains the latest 50 entries in memory, with totals across all calls in this page session. Closing the panel keeps logging. **Clear**, clearing the voice session, or reloading the document resets the log and totals.

On another test site, use `debug: true` alongside `personalKey: true` for the toggle, or `debug: { open: true }` to start with the panel open. The inspector is disabled by default on external embeds. Only enable it where displaying command text and page labels is appropriate.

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
