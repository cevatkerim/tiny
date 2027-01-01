<p align="center">
  <img src="extension/icon128.png" alt="" width="76" height="76">
</p>
<h1 align="center">Tiny Assistant</h1>
<p align="center">
  Find a control, a help page or a story by describing it out loud.<br>
  Speech recognition, search and intent matching run in your browser by default.
</p>
<p align="center">
  <a href="https://github.com/cevatkerim/tiny/releases/latest"><strong>Download for Chrome</strong></a> ·
  <a href="https://tinyasr-orbit-guide.k-324.workers.dev/">Try the live widget</a> ·
  <a href="widget/README.md">Embed on your site</a> ·
  <a href="docs/RECORDER.md">Run the recorder</a>
</p>

![Tiny Assistant offering three headline suggestions above its voice bar on Meridian](docs/images/voice-bar.png)

Ask **“How do I recover a deleted file?”** and Tiny can highlight **Version history**, even when those words never appear in your question. Speak or type into the bar, review the match and choose whether to follow the link. You can try the local features without an account or API key.

| What you want to do | Where to start |
| --- | --- |
| Navigate websites you use | The [Chrome extension](extension/README.md) adds the bar to sites you choose. It can remember the site and search a saved index when you return. |
| Add voice navigation to your own product | The [JavaScript widget](widget/README.md) discovers page controls. Site owners can connect specific app actions. |
| Transcribe a recording or measure latency | The [recorder](docs/RECORDER.md) streams drafts and final text, exports subtitles and supports optional text replies. |

## Try a voice command

Open the [Orbit demo](https://tinyasr-orbit-guide.k-324.workers.dev/) in a recent browser. The demo has the widget built in. Choose **Talk to Orbit** and allow microphone access, or use the keyboard button. The first voice command downloads about 36 MB of speech assets.

| Try saying | What to look for |
| --- | --- |
| “Where is the reporting period?” | A highlight around the date selector on Overview. |
| “Show the last seven days of workflow activity.” | The dashboard changes its reporting period. |
| “Where can I download my invoice?” | Orbit opens Billing and points to the latest invoice control. |

Orbit uses fictional data and a [small action adapter](widget/site/actions.js). The extension can highlight controls on other sites. It never submits forms or presses arbitrary buttons on your behalf.

<details>
<summary>See the embedded widget on Orbit</summary>

![The Orbit dashboard with its voice command bar](docs/images/widget.png)

[Open the timing inspector](https://tinyasr-orbit-guide.k-324.workers.dev/?debug=1) and compare the same command with a 920 ms and a 400 ms silence delay. A shorter wait can cut off a natural pause. [How to read the timing breakdown](widget/README.md#read-the-timing-breakdown)

</details>

## Install the Chrome extension

Choose one ZIP from the [latest GitHub release](https://github.com/cevatkerim/tiny/releases/latest). Both editions include the speech and search models. No build tools or API key are needed.

| Download | Choose this if you want |
| --- | --- |
| [**Standard** · 54 MiB](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Chrome.zip) | Voice commands, local label matching and MiniLM search. Start here. |
| [**Kev** · 367 MiB](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Kev.zip) | Everything in Standard plus an experimental local 0.6B model for matching paraphrases to controls. |

1. Extract the ZIP to a folder you can keep. In desktop Chrome 116 or later, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the extracted folder containing `manifest.json`. Pin Tiny Assistant in the toolbar.
2. Visit [Meridian news](https://tiny-guide-reading-room.k-324.workers.dev/). Click the toolbar icon, leave **Remember this site** checked, turn on **Enable on this site** and approve Chrome’s site access prompt.
3. Move the pointer to the bottom center or press **Alt+Shift+S** (**Option+Shift+S** on Mac). Choose **Talk to Tiny** or the keyboard. For the first microphone permission, follow the extension tab and then return to the page.

[Verify the download and update an existing installation](extension/README.md#install-one-edition) · [Build from source](#development)

### Remember a site and search it again

**Remember this site** brings the bar back when you revisit the same origin, open a new tab there or restart Chrome. Tiny saves your bar preferences and checks the Chrome grant each time. Uncheck the option before enabling to try it in one tab.

**Search by meaning** indexes eligible content as you browse. Switch on **Keep index for 7 days** to reuse titles, paths and embeddings after a restart. The index lives in extension-owned IndexedDB. Sites cannot read it. Raw passages are discarded after encoding.

**Prefetch linked pages** is a separate choice. It lets Tiny read eligible public links from the active page. It starts off and stays off after a restart, even when the bar and index return.

[Site permissions and data removal](extension/README.md#remember-a-site) · [Storage limits](extension/README.md#storage-and-privacy)

### Test the search

The [Meridian example](examples/reading-room.mjs) contains ordinary HTML with no Tiny integration. Use the hosted links below or run `npm run demo` to serve the same pages on your machine at `http://127.0.0.1:4174`.

| Page | Say or type | Expected result |
| --- | --- | --- |
| [News](https://tiny-guide-reading-room.k-324.workers.dev/) | “Show me something about spacewalks.” | **Two spacewalks to keep a station cool** |
| [News](https://tiny-guide-reading-room.k-324.workers.dev/) | “Paying for teeth treatment” | **What dental insurance really covers** |
| [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help) | “How do I recover a deleted file?” | **Version history** |
| [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help) | “How do I stop white borders after trimming?” | **Print proofs** |

Turn on **Search by meaning** for these examples. For questions about details inside a guide, open it once or enable **Prefetch linked pages** on the demo and wait for indexing to finish.

![Tiny highlights the Version history guide on the Studio Help page](docs/images/search-result.png)

**Try a detail that is missing from the headline.** Open [the spacewalk story](https://tiny-guide-reading-room.k-324.workers.dev/orbit) with search and seven-day storage enabled. Wait for the story to appear in **Debug → Index**. Restart Chrome and open [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help) in a new tab. Ask “Find the story about torn gloves.” Tiny can find the story from the saved index while prefetch is off.

### Inspect a decision

On the [action check demo](https://tiny-guide-reading-room.k-324.workers.dev/checks), enable search and prefetch. Choose **Open debug panel → Prefetch → Actions**. Expand a row to see the evidence.

* **Rules** skip explicit actions such as “Add to cart”, “Delete” and “Order now”.
* **MiniLM** checks remaining candidates against local examples. “Take my money” scored **0.741** against “Take my payment”, above the **0.50** cutoff. The score measures similarity to an action example.
* **Read** and **Skipped** show outcomes for other links, including duplicates, blocked URLs and unsuitable responses.

Only enable prefetch on trusted sites. The browser requests direct same-origin HTML without credentials or redirects. A server can still change state on a GET request, and the classifier can miss actions. [Read the safeguards and limits](extension/README.md#search-inside-unopened-pages).

The **Commands** tab groups speech timing, optional provider requests, token counts and reported cost by command. The bar works with Debug closed.

<p align="center">
  <img src="docs/images/remember-site.png" width="328" alt="Chrome popup with Remember this site, Search by meaning and Keep index for 7 days enabled">
  &nbsp;
  <img src="docs/images/prefetch-actions.png" width="277" alt="Prefetch audit explaining why MiniLM blocked Take my money">
</p>

## Embed the bar

Run `npm run build:widget` and serve `dist/widget/tiny-guide.js` and `dist/widget/licenses.txt` from your own HTTPS site. With the module at the site root, add this after the page UI renders.

```html
<script type="module">
  import { mountGuide } from '/tiny-guide.js'

  mountGuide({ name: 'Help', scope: 'my-app' })
</script>
```

Start with ordinary headings, links and accessible names. Use `data-guide-ignore` to exclude sensitive sections. See [integration examples](widget/README.md#site-owner-controls) for private backend matching, explicit destinations and app-specific actions. Never ship a shared provider key in client JavaScript.

## How it works

| Stage | Implementation |
| --- | --- |
| Capture | [AudioWorklet](public/capture.js) produces 16 kHz audio frames. [TinyASR](public/recognizer.js) streams draft and final words. The [pause detector](engine/endpoint.js) ends a turn after silence and a stable draft. |
| Discover | The [page scanner](engine/discover.js) collects visible controls, headings and links. Tiny [ranks labels](engine/ranking.js) locally and can return a highlight without calling a model. |
| Retrieve | The extension [encodes text](extension/kev/embed-worker.js) in a worker and [ranks matches](engine/semantic.js) by meaning. Its [site index](extension/search.js) can reuse an [IndexedDB snapshot](extension/page-cache.js). |
| Act | The [extension controller](extension/controller.js) checks the active document and the [page adapter](extension/page.js) verifies the target again. The [widget](widget/entry.js) uses the same speech and matching modules. |

**Privacy.** Audio stays on the device. Optional OpenRouter matching in the extension and widget can send command text and up to 32 page labels. The recorder has its own [conversation and provider settings](docs/RECORDER.md#use-an-openrouter-key). Keep secrets out of typed commands because the host page can observe keystrokes.

## Development

[Build and test the extension](extension/README.md#build-and-test) · [Run the offline widget](widget/README.md#run-entirely-offline) · [Recorder setup and exports](docs/RECORDER.md) · [Compare Kev and Jev](engine/jev-options.md)

Use Node.js 24, npm and `curl`. Run these commands from the repository root. The first extension build downloads pinned model files and verifies their checksums.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test                       # Unit tests, no browser required
npm run build:widget
npm run test:widget
npm run build:extension
npm run test:extension
npm run screenshots            # Refresh docs/images using the local demos
```

Load `dist/extension/` in Chrome using the [installation steps](#install-the-chrome-extension). To prepare both release ZIPs and their checksums, install `zip` and `unzip` and run `npm run release:prepare`.

Browser tests use Chromium at `/usr/bin/chromium` or the path in `CHROME_BIN`. The [fixture](tests/extension-fixture.js) runs the packaged scripts and local models with simulated Chrome APIs. [Check site and microphone permission prompts in desktop Chrome](extension/README.md#check-a-release-in-desktop-chrome).

## License

Tiny Assistant’s original code, documentation and examples are open source under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and the [licensing guide](docs/LICENSING.md) for attribution, third-party terms and the separate recorder sample.
