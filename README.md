<p align="center">
  <img src="extension/icon128.png" alt="" width="68" height="68">
</p>
<h1 align="center">Tiny Assistant</h1>
<p align="center">
  Navigate websites by voice with a browser extension or an embeddable widget.<br>
  Speech recognition and intent matching run on your device by default.
</p>
<p align="center">
  <a href="https://tiny-assistant-meridian.k-324.workers.dev/"><strong>Try it on Meridian</strong></a> ·
  <a href="#install-the-chrome-extension">Chrome</a> ·
  <a href="#firefox-and-safari">Firefox and Safari</a> ·
  <a href="#models-and-dependencies">Models</a> ·
  <a href="#embed-the-bar">Embed the widget</a>
</p>

<p align="center">
  <a href="https://www.buymeacoffee.com/cevatkerim" target="_blank" rel="noopener noreferrer"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" width="217" height="60" style="height: 60px !important;width: 217px !important;"></a>
</p>

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/cevatkerim/tiny@main/docs/video/tiny-assistant.mp4"><img src="docs/video/tiny-assistant-preview.webp" alt="Tiny Assistant finds a story by meaning, scrolls, fills in a form and refuses a password, all by voice" width="800"></a>
</p>
<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/cevatkerim/tiny@main/docs/video/tiny-assistant.mp4"><strong>▶ Watch the 80-second video with sound</strong></a>
</p>

[![Try the embedded Tiny Assistant on Meridian, a sample magazine with clickable voice commands](docs/images/meridian-widget.png)](https://tiny-assistant-meridian.k-324.workers.dev/)

**[Try Tiny Assistant without installing anything](https://tiny-assistant-meridian.k-324.workers.dev/)** on Meridian, a sample magazine. Type “Find an article about electric cars” or tap a suggestion. Tiny highlights the headline. Choose **Open article** to read it. You can do all of this without a model download, account or API key.

For voice, choose **Talk to Tiny → Download & talk** to approve about 36 MB for TinyASR. Allow microphone access and speak in English. Speech and matching run on your device. [Inspect command timing](https://tiny-assistant-meridian.k-324.workers.dev/?debug=1).

Select **Try MiniLM and Kev** above the bar or use its chip icon. Enable either model and tap the example that appears. The picker includes a shared 14 MB runtime in the first download size.

| Optional download | Try on the magazine homepage | What Tiny highlights |
| --- | --- | --- |
| MiniLM · 24 MB | “Paying for teeth treatment” | The story about dental insurance |
| Kev 0.6B · 359 MB | “I want to look up keywords” | The Search button |

**Saved in this browser** means the files can be reused on this site. Turn a model off to free memory or select **Clear model downloads** to delete saved files. If the browser removes them, Tiny asks before downloading again. [How caching works](widget/README.md#try-meridian-without-an-extension) · [Privacy policy](https://tiny-assistant-meridian.k-324.workers.dev/privacy)

Scroll or interact with the page to tuck the bar away. Hover near the bottom center, tap the gold handle or press **Alt+Shift+S** to bring it back.

## Install the Chrome extension

Use Tiny on sites you choose, even if they haven’t installed the widget. Pick one ZIP from the [latest release](https://github.com/cevatkerim/tiny/releases/latest) for desktop Chrome 116 or later.

| Download | What’s included |
| --- | --- |
| [**Standard** · 58 MiB](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Chrome.zip) | Start here for voice commands, local word matching and semantic search. |
| [**Kev** · 370 MiB](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Kev.zip) | Everything in Standard plus **Kev Browser Use 0.6B** for matching paraphrases to controls. Experimental. |

1. Extract the ZIP. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Visit [Meridian without the widget](https://tiny-guide-reading-room.k-324.workers.dev/) to test the extension. Click the Tiny Assistant toolbar icon and turn on **Enable on this site**. Leave **Remember this site** checked to restore the bar on future visits, or uncheck it for one tab.
3. Move the pointer to the bottom center or press **Alt+Shift+S** (**Option+Shift+S** on Mac). Choose **Talk to Tiny**. The first time, allow microphone access in the extension tab, return to Meridian and tap again.
4. Ask about spacewalks. Choose **Open article** to read **Two spacewalks to keep a station cool**.

In a web app, ask **“Where can I see my messages?”** to highlight **Messaging**, **Messages** or **Inbox**. **“Open Notifications”** follows a unique, eligible same-site navigation link. If Tiny can only verify a visible toolbar caption, it highlights it for you to click. **“Find an article about notifications”** searches content. [How label matching works](extension/README.md#web-app-navigation).

In the **0.9.5 extension test builds**, say or type **“Go back”**, **“Go forward”**, **“Reload the page”**, **“Scroll down”** or **“Zoom to 150%”** in English, German, French, Spanish, Italian or Turkish. **“Take a screenshot”** opens a local preview. Save it with **Save PNG**. After checking a highlight, say **“Click it”** to activate an eligible target or **“Right click”** to request the site’s own menu. [Commands and limits](extension/README.md#browsing-commands).

Open **Debug → Controls** to see which controls Tiny found or skipped and why. Search by name or reason, then select a found row to highlight it. [Try the toolbar checks](extension/README.md#test-a-web-app-toolbar).

[Verify or update your installation](extension/README.md#install-one-chrome-edition) · [Site permissions](extension/README.md#remember-a-site) · [Build from source](#development)

## Firefox and Safari

These **unsigned desktop test builds** include TinyASR and MiniLM. Voice and Debug open in separate windows. Choose **Start speaking** in the voice window to grant microphone access.

| Download | Temporary installation |
| --- | --- |
| [Firefox 140+](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Firefox.zip) | Extract the ZIP. In `about:debugging#/runtime/this-firefox` choose **Load Temporary Add-on** and select `manifest.json`. Firefox uses local matching only. |
| [Safari 18.4+ on macOS](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Safari.zip) | Enable web developer features in Safari. In **Settings → Developer → Add Temporary Extension**, select the ZIP. Native Safari testing is pending. |
| [Safari with Kev · 370 MiB](extension/README.md#try-kev-in-safari) | Experimental Mac build with local paraphrase matching. Choose one Safari edition. The model loads on the first command that needs it. |

[Testing instructions and limits](extension/README.md#firefox-and-safari) · [Store submission guides](docs/store/SUBMISSION.md)

## Models and dependencies

The extensions and widget share a [local matcher](engine/ranking.js) that compares your words with page labels. Each extension ZIP includes the models below. Speaking a language other than English, Russian or Ukrainian needs one more download, which Tiny asks about first.

| On-device model | Where it runs and what it does |
| --- | --- |
| [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) | Transcribes speech in real time in the extension, widget and recorder. |
| [TinyLID](https://github.com/dkaraush/tinyasr/blob/82df8aaa266baacd80f54f80459028dd24e55b31/INTEGRATION.md#4-choose-the-language-to-recognize) | In the extensions, **Auto-detect** identifies English, Russian or Ukrainian on your device. The detector loads only when you use this mode. |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Detects speech in microphone audio wherever TinyASR runs. |
| [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) · `q8` | The widget searches the current page by meaning with 384-dimensional embeddings. The extensions also index across pages and flag likely action links before prefetch. |
| [Kev Browser Use 0.6B](https://huggingface.co/arbazsiddiqui/kev-0.6b-browser-use-ONNX) · `q4f16` | The widget and Kev extension can score up to ten candidate controls and choose “none.” A prediction alone never clicks a button. |

**Spoken language** in the [extension settings](extension/README.md#spoken-language) covers all 73 languages TinyASR supports. English (default), Russian, Ukrainian and Auto-detect between those three are built in. Others, such as Spanish, Turkish or Japanese, download once at 30 to 40 MB. Tiny highlights labels and headlines in the language of the page. Semantic search works best in English and Tiny does not translate. The web demo uses English. The [standalone recorder](docs/RECORDER.md) lets you select any of the three languages and export subtitles.

<details>
<summary>Runtime versions, model sources and build tools</summary>

- The [speech worker](public/recognizer.js) uses [TinyASR WebAssembly API 10](https://github.com/dkaraush/tinyasr), the `en-ru-uk` language pack and Silero VAD from [revision 82df8aa](https://github.com/dkaraush/tinyasr/tree/82df8aaa266baacd80f54f80459028dd24e55b31).
- The extension and widget run MiniLM and Kev in Web Workers using [Transformers.js 4.3.0](https://github.com/huggingface/transformers.js) and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) on WebAssembly. No GPU is required.
- [open-jev 0.1.2](https://github.com/nico-martin/open-jev) runs Kev Browser Use, a browser-specific fine-tune of [Kev](https://huggingface.co/jaredpalmer/kev-0.6b) based on [Qwen3-0.6B-Base](https://huggingface.co/Qwen/Qwen3-0.6B-Base). See the [runtime versions](extension/kev/package.json), [model revisions and checksums](engine/model-manifest.js) and [local benchmarks](engine/jev-options.md#what-we-measured).
- The [main package](package.json) uses Vite for builds, Marked to render the privacy page, Playwright Core for browser tests, Lucide for icons, Albert Sans and Inter for fonts, and `ws` for the recorder’s optional Realtime bridge.

</details>

**Optional cloud matching.** In Chrome, Safari or a configured embed, connect your own OpenRouter key to use [Jev 1.16](engine/jev-options.md), Mistral 5 Nano or GPT-4.1 Mini. Each request can send your command text and up to 32 short page labels. Audio and the site index stay local. Provider charges may apply. Firefox and the public Meridian demo use local matching only.

Keep secrets out of typed commands. The host page can observe keystrokes.

## Search by meaning

The embedded demo searches the current page. For cross-page search, turn on **Search by meaning** in the extension popup. Tiny indexes content as you browse. **Keep index for 7 days** saves titles, paths and embeddings in the extension’s IndexedDB so you can search again after a restart.

- **Find a detail inside a story.** On [Meridian](https://tiny-guide-reading-room.k-324.workers.dev/), open **Two spacewalks to keep a station cool**. Wait for it to appear in **Debug → Index**, return to the homepage and ask “Find the story about torn gloves.”
- **Search pages you haven’t visited.** On [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help), enable **Prefetch linked pages** and wait for indexing. Ask “How do I recover a deleted file?” Tiny highlights **Version history**.

![Tiny highlights Version history on Studio Help after a question about recovering a deleted file](docs/images/search-result.png)

**Prefetch is off by default.** It requests eligible same-origin pages without cookies or redirects. Rules and MiniLM can miss action links, so only enable it on sites you trust. [Review the safeguards](extension/README.md#search-inside-unopened-pages).

<details>
<summary>Inspect skipped links, latency and cost</summary>

Try the [action check demo](https://tiny-guide-reading-room.k-324.workers.dev/checks) with search and prefetch enabled. In **Open debug panel → Prefetch → Actions**, expand a link to see which rule or model score blocked it. **Commands** shows timing, requests and reported cost per command. Adjust **Silence delay** there to test shorter pauses.

<p align="center">
  <img src="docs/images/remember-site.png" width="328" alt="Site permission and index settings">
  <img src="docs/images/prefetch-actions.png" width="277" alt="Debug panel showing why MiniLM blocked a payment link">
</p>

[Debug panel guide](extension/README.md#inspect-decisions-in-debug) · [Storage and data removal](extension/README.md#storage-and-privacy)

</details>

## Embed the bar

Run `npm ci` and `npm run build:widget`. Serve `dist/widget/tiny-guide.js` and `dist/widget/licenses.txt` from the root of your HTTPS site. Add the module after the page UI renders.

```html
<script type="module">
  import { mountGuide } from '/tiny-guide.js'

  mountGuide({ name: 'Tiny', scope: 'my-app' })
</script>
```

The widget discovers headings, links and controls by their accessible names. Use `data-guide-ignore` to exclude sensitive sections. [Add MiniLM and Kev](widget/README.md#offer-on-device-models), [connect specific app actions](widget/README.md#site-owner-controls) or [run entirely offline](widget/README.md#run-entirely-offline).

## Development

Use Node.js 24, npm and `curl`. The first extension build downloads the pinned models and verifies their checksums.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test
npm run build:extension
```

Load `dist/extension/` using the [installation steps](#install-the-chrome-extension). Run `npm run demo` for the local search examples. From a Git checkout, `npm run release:prepare` packages the five extension builds, Firefox source, store materials and checksums (requires `zip` and `unzip`).

[Extension builds and tests](extension/README.md#build-and-test) · [Widget integration](widget/README.md) · [Recorder setup](docs/RECORDER.md)

## License

Tiny Assistant’s original code, documentation and examples use the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and the [licensing guide](docs/LICENSING.md) for third-party terms and the separate recorder sample.
