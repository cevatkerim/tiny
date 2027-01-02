<p align="center">
  <img src="extension/icon128.png" alt="" width="58" height="58">
</p>
<h1 align="center">Tiny Assistant</h1>
<p align="center">
  <strong>Navigate websites by voice or text.</strong><br>
  Speech recognition and matching run on your device by default. No API key needed.
</p>
<p align="center">
  <a href="https://tiny-assistant-meridian.k-324.workers.dev/"><strong>Try Tiny on a sample news site</strong></a><br>
  <a href="#install-the-chrome-extension">Install for Chrome</a> ·
  <a href="#embed-the-bar">Add Tiny to your site</a>
</p>

In a web app, say or type **“Where can I see my messages?”** Tiny looks for **Inbox**, **Messages** or **Messaging** on the page and highlights the match.

Use the **browser extension** on sites you choose, or add the **widget** to your own site for visitors.

## Try it without installing

[Open the demo](https://tiny-assistant-meridian.k-324.workers.dev/). Meridian is a sample news site with Tiny built in. You can try these steps without an account, microphone or model download.

1. Tap **“Find an article about electric cars”** above the bar at the bottom of the page. If the suggestion is hidden, choose the keyboard icon, type the request and press **Enter**.
2. Look for the gold outline around the headline **Small electric cars take the mountain road**.
3. Choose **Open article** to read it.

**Want to speak instead?** On the [demo homepage](https://tiny-assistant-meridian.k-324.workers.dev/), choose **Talk to Tiny → Download & talk**. Approve the 36 MB speech download, allow microphone access and say “Find dental insurance” in English.

**Lost the bar?** Move your pointer to the bottom center of the page, tap the gold handle or press **Alt+Shift+S** (**Option+Shift+S** on Mac).

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/cevatkerim/tiny@main/docs/video/tiny-assistant.mp4"><img src="docs/video/tiny-assistant-preview.webp" alt="Tiny finds a story, scrolls and fills in a form by voice in the browser extension" width="640"></a><br>
  <a href="https://cdn.jsdelivr.net/gh/cevatkerim/tiny@main/docs/video/tiny-assistant.mp4">Watch the extension in action (80 seconds, with sound)</a>
</p>

## Install the Chrome extension

Start with the Standard edition for **desktop Chrome 116 or later**. It includes English speech recognition and search. Install it manually from GitHub.

1. [Download Tiny Assistant for Chrome](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Chrome.zip) (Standard, about 58 MiB). Extract the ZIP into a folder you can keep.
2. Open `chrome://extensions` in Chrome. Turn on **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
3. Pin **Tiny Assistant** from Chrome’s Extensions menu. Open a regular website and select Tiny in the toolbar.
4. Turn on **Enable on this site**. To keep Tiny available on future visits, leave **Remember this site** checked and approve Chrome’s request for site access. For this tab only, uncheck **Remember this site** before enabling Tiny.
5. Close the popup. Move the pointer to the bottom center of the page or press **Alt+Shift+S** (**Option+Shift+S** on Mac) to show the bar.
6. Choose **Talk to Tiny**. The first time, allow the microphone in the extension tab, return to your site and choose **Talk to Tiny** again. Tap once for each new request.

Prefer typing? Select the keyboard icon in the bar. If you see two bars on the demo, [use this copy without the widget](https://tiny-guide-reading-room.k-324.workers.dev/) and enable the extension there.

### Try site tools with WebMCP

Use Tiny Assistant **0.10.0** for Chrome (Standard or Kev) with [experimental WebMCP enabled](examples/cinema/README.md#test-in-chrome). Enable Tiny on the site. By default, you review every tool call.

- [CMC Cinemas](https://cevatkerim.github.io/tiny/) — Say or type **“Two seats after 8 PM.”** Check the time and group size, then choose **Run tool** to see which films have room.
- [Soundroom](https://cevatkerim.github.io/tiny/soundroom/) — Try **“I’d like to find headphones.”** When Tiny asks for a brand and maximum price, answer **“Apple headphones below $200.”** Review the details and choose **Run tool** to filter the sample catalog.

Both editions check direct matches first, without waiting for a model. If an English request has no direct match, the [Kev edition](extension/README.md#install-one-chrome-edition) can suggest a tool and fill in details from your request on your device. Check each suggestion and choose **Run tool**, even in hands-free mode.

**Try hands-free voice commands.** In **Assistant settings**, turn on **Hands-free site tools**. It starts off for each site. Tiny can run a clear English voice search automatically when the site marks the tool as read-only. Enable this only on sites you trust because a site can mislabel its tools.

- At CMC, say **“I need ticket to Low Tide after 8pm”** to find the 8:15 PM showing. No ticket is booked.
- At Soundroom, say **“Add one Apple Drift to my cart.”** Check the item and quantity, then say **“Confirm”** or **“Cancel”** when prompted.

Leave **Listen for site tool replies** on (the default) to answer by voice. Tiny can reopen the microphone once for missing details and separately for confirmation. You start each new command. Typed requests keep the microphone off and still require **Run tool**.

[How site tools work](extension/README.md#use-a-sites-webmcp-tools) · [Expose a tool on your site](examples/cinema/README.md#how-to-expose-a-tool)

### What can I say?

Try these in the extension. The sample news widget focuses on finding articles and controls.

| Say or type | What happens |
| --- | --- |
| “Where can I find my invoices?” | Tiny highlights **Invoices** if it’s on the page. |
| “Open Notifications” | Tiny can follow a **Notifications** link on the same site if there’s a single clear match. |
| “Scroll down” | The page or a scrollable panel moves down. |
| “Enter Jack as first name” | Tiny fills the **First name** field. You review and submit the form yourself. |

Tiny skips password fields and never submits forms. See [browsing commands](extension/README.md#browsing-commands), [form commands](extension/README.md#fill-in-a-form) and [what works in each language](extension/README.md#what-works-in-each-language).

[Verify the download](extension/README.md#verify-the-download) · [Update Tiny](extension/README.md#update-an-existing-installation) · [Site permissions](extension/README.md#remember-a-site) · [Troubleshooting](extension/README.md#troubleshooting) · [Other downloads](https://github.com/cevatkerim/tiny/releases/latest)

### Firefox and Safari

The [Firefox 140+ and Safari 18.4+ builds](extension/README.md#firefox-and-safari) are unsigned, temporary desktop builds. Safari requires macOS. For voice, choose **Start speaking** in the separate window. Automatic voice follow-ups are available only in Chrome.

## Privacy

Tiny processes speech and matches commands on your device by default. Meridian uses local matching only. Running a site tool shares its inputs with the website, including when a hands-free search runs automatically. Websites can observe keystrokes, so keep passwords and other secrets out of the bar.

Optional OpenRouter matching in Chrome, Safari or a configured widget can send your command text and up to 32 short page labels to a provider. Audio stays local. Provider charges may apply.

[Demo privacy policy](https://tiny-assistant-meridian.k-324.workers.dev/privacy) · [Extension privacy and storage](docs/store/PRIVACY.md)

## Search by meaning

Try the [sample help center](https://tiny-assistant-meridian.k-324.workers.dev/help). Choose the chip icon in the bar, download **MiniLM** (38 MB including the shared runtime on first use) and try **“Working without internet”**. Tiny highlights **Offline editing**.

The widget searches the current page. In the extension, turn on **Search by meaning** to search pages as you visit them. **Prefetch linked pages** also requests unvisited pages. It’s off by default. Enable it only on sites you trust.

[Search settings and safeguards](extension/README.md#search-inside-unopened-pages) · [Inspect a command](https://tiny-assistant-meridian.k-324.workers.dev/?debug=1)

## Embed the bar

Tiny uses the names of headings, links and controls already on your page. With Node.js 24 and npm, run `npm ci` and `npm run build:widget`. Serve `dist/widget/tiny-guide.js` and `dist/widget/licenses.txt` from the root of your HTTPS site. Add this after the page renders.

```html
<script type="module">
  import { mountGuide } from '/tiny-guide.js'

  mountGuide({ name: 'Tiny', scope: 'my-app' })
</script>
```

Use `data-guide-ignore` to exclude sensitive sections.

[Widget guide](widget/README.md) · [Add MiniLM and Kev](widget/README.md#offer-on-device-models) · [Connect app actions](widget/README.md#site-owner-controls) · [Run offline](widget/README.md#run-entirely-offline)

## Models and dependencies

<details>
<summary>Speech, search, optional models and download sizes</summary>

- [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) transcribes speech. [Silero VAD](https://github.com/snakers4/silero-vad) detects speech. The extension includes English, Russian and Ukrainian and can distinguish them automatically with TinyLID. Tiny asks before [downloading other languages](extension/README.md#download-a-language).
- [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) matches requests to content by meaning. The extension includes it. The widget downloads 24 MB plus a shared 14 MB runtime if needed.
- [Kev Browser Use 0.6B](https://huggingface.co/arbazsiddiqui/kev-0.6b-browser-use-ONNX) is an experimental option for matching paraphrases to controls. The Kev extension can also suggest WebMCP tools. A prediction alone never clicks a button or runs a tool. The widget downloads 359 MB plus the runtime if needed. The separate Kev extension is about 370 MiB. Install only one edition per browser.

[Widget downloads and removal](widget/README.md#try-meridian-without-an-extension) · [Model revisions](engine/model-manifest.js) · [Local test results](engine/jev-options.md#what-we-measured) · [Third-party licenses](docs/LICENSING.md)

</details>

## Development

Use Node.js 24, npm and `curl`. The build takes its version from the [extension manifest](extension/manifest.json). To reproduce a specific [release](https://github.com/cevatkerim/tiny/releases), check out its Git tag first. The first build downloads the pinned models and verifies their checksums.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test
npm run build:extension
```

Load `dist/extension/` in Chrome using **Load unpacked**. Run `npm run demo` for local search examples.

To package all five browser builds, the Firefox source, store materials and checksums, run `npm run release:prepare` in a Git checkout with `zip` and `unzip` installed.

[Build and test](extension/README.md#build-and-test) · [Store submission](docs/store/SUBMISSION.md) · [Standalone recorder](docs/RECORDER.md) · [Report an issue](https://github.com/cevatkerim/tiny/issues)

## License

Tiny Assistant’s original code, documentation and examples use the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and the [licensing guide](docs/LICENSING.md) for third-party terms.

[Buy me a coffee](https://www.buymeacoffee.com/cevatkerim)
