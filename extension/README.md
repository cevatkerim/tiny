# Tiny Guide for Chrome

Open the side panel on a regular web page, then use speech or text to find a story, heading, field, link or button. The site needs no widget or page map. This is an unpacked Manifest V3 prototype for desktop Chrome 116 or later.

## Install one edition

1. Extract the ZIP into a folder you can keep. The folder should contain `manifest.json`.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select that folder.
3. Pin **Tiny Guide** from Chrome’s Extensions menu. Open a normal HTTP or HTTPS website and click the toolbar icon to grant access to that tab.
4. Type a command or select **Talk to Tiny**. Allow microphone access for the extension. If Chrome blocks the prompt, choose **Set up mic** to grant it from an extension tab, return to the site and click the toolbar icon again.

| Package | Matching on this device | When to use it |
| --- | --- | --- |
| Tiny-Guide-Chrome.zip | Word matching and MiniLM | Start here for article search and quick navigation. |
| Tiny-Guide-Kev.zip | Adds Kev Browser Use 0.6B in a separate worker | Try paraphrases for controls offline. Uncheck **Use Kev on device** to compare with word matching. Kev can take several seconds to start. |

Both editions package TinyASR and run without a key. The settings gear enables optional paid matching through OpenRouter. Connecting a provider replaces the on-device matcher for model requests. Disconnect to return to local mode. More about [Kev and Jev](../engine/jev-options.md).

To update an existing unpacked installation, close the panel and copy the extracted files into the folder Chrome already uses. The smaller `Tiny-Guide-Kev-0.3.0-update.zip` is for Kev 0.2.0. Copy its contents beside the existing `manifest.json`, replacing matching files. Keep the existing `models/` directory and runtime files. Click **Reload** on the Tiny Guide card at `chrome://extensions`, confirm version **0.3.0**, refresh the site and reopen the side panel.

## Test search by meaning

1. Open [Meridian](https://tiny-guide-reading-room.k-324.workers.dev/), a static [sample news site](../examples/reading-room.mjs) with no widget. Click the Tiny Guide toolbar icon, enable **Search by meaning** and wait for **5 indexed**. The first scan loads the bundled model. No API key is needed.
2. Try typing “Find the article on dental insurance” or “paying for teeth treatment”. Both should highlight **What dental insurance really covers**. Try speaking the same command with **Talk to Tiny**. The **Debug** panel shows what TinyASR heard, time spent waiting for the index, MiniLM time, the top similarity score and any provider charges.
3. Try “Show me something about spacewalks” and “astronauts fixing a cooling failure”. Both should highlight **Two spacewalks to keep a station cool**. Select **Open article** and wait for **Article text** in **Articles**.
4. Return to **All stories** and open the forest story in the same tab. Ask “Find the story about torn gloves”. That detail appears only in the spacewalk article body. Tiny should offer to reopen it. Navigation requires your confirmation.

The switch applies to this origin. Pages with other hostnames, protocols or ports have separate indexes. Open **Articles** to see what was captured. **Turn off & clear** removes this site's index. **Site map** has separate controls for visited pages and control labels.

## Find articles by topic

On a news page, try “Find an article about cars” or “Show me the space walks story.” Tiny looks through the loaded headlines, including stories below the fold. It matches plural forms, selected related words and readable section names. If several stories match, use the arrows or say “Next article” or “Previous article.” **Open article** follows an eligible same-site link after checking the target again. Saying “Open Cars” can still open a uniquely named navigation section.

With **Search by meaning** off, Tiny checks the loaded headlines. For an unresolved story request, the selected model can choose from a shortlist of headlines. An explicit topic request with no headlines yields no result. **Debug** shows the local match count and, when Kev runs, its shortlist.

With the switch on, Tiny also searches the site's session index. It checks for newly added cards while you scroll and scans again on commands. On a feed, it reads visible headlines and short previews. When you visit a story, it samples up to eight passages from the first 10,000 characters of eligible paragraphs. It never follows links to collect text. A loaded headline can be highlighted even when its address is unsuitable for saving. For sites with unusual layouts, try scrolling, rescanning or opening the story. Check the **Articles** tab for which items are available.

The packaged [quantized MiniLM model](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9) runs in a local WebAssembly worker. The [ranker](../engine/semantic.js) compares the query with the best matching passage for each story, using cosine similarity and a small bonus for matching topic words. **Possible match** marks a weak score or a close tie. A similarity score is not a probability.

## Try a few commands

- Pick a label under **Page**. Tiny scrolls there and draws a temporary outline. Press Escape on the page to dismiss it.
- Say “Highlight search” or “Where is pricing?” Substitute a label that actually exists on your page. Select **Open link** to follow an eligible result.
- Say “Open Products” or “Go to Help” for a unique matching navigation link. Tiny can open it directly when the link has an eligible same-origin URL. A model selection alone can only highlight an element.
- Visit several pages with the panel open. Open **Site map** and expand **Saved controls and headings**. Choose a saved control to revisit its page and highlight it. From another page, ask for a previously seen control. **Open and highlight** confirms the suggested move.
- Use **Debug** to inspect command latency, tune silence detection, and inspect any OpenRouter calls and charges. The Kev edition shows local model load and inference separately. No API charge applies to local work.

If a site changes after loading, press the rescan button. Spoken and typed commands scan again before matching. The page script rechecks the exact document, element and label before highlighting or following a link. It never submits forms, types into the page or activates arbitrary buttons. Eligible navigation uses the link URL, so sites that rely on click handlers may need a manual click.

## Access, memory and privacy

- The toolbar gesture grants [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) on one tab. A new origin requires another click. The extension requests no permanent host permissions. The [side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) handles microphone access and matching. An isolated script inspects the main document when requested.
- The extension observes visits while the panel is open and authorized. There is no background crawl. [Chrome session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session) holds up to 20 visited routes per origin with up to 32 short names per route. Revisiting replaces the previous snapshot. The oldest maps expire as more sites are added. Restarting Chrome or reloading the extension clears the maps.
- Uncheck **Remember controls** to pause map updates. Choose **Forget map** to erase the current site’s entries. If learning stays enabled the next visit or rescan can add the page again. Clear both the map and the article index before changing accounts on a shared computer.
- **Search by meaning** starts off. Chrome session storage retains up to 160 eligible stories per origin across six origins, favoring stories you opened. Entries contain the title, path, a content fingerprint, a flag for article text and numeric embeddings. Raw excerpts are discarded after encoding. These records can reveal reading interests. Reloading the extension or restarting Chrome clears them. Turning off indexing leaves the separate debug history intact until you clear it or change tabs.
- The map skips complex or sensitive-looking URLs and labels. These filters are heuristic. A public-looking heading could still identify a person. The extension avoids form values, raw page bodies and credentials. It does not retain audio. The debug log lives in panel memory and resets on tab or site changes.
- In online mode, the command and up to 32 short labels from the current page can go to OpenRouter. The provider receives no cached map, index, passages, audio or page URLs. MiniLM article searches run locally. Avoid online matching on sensitive sites. A tab or site change, closing the panel or **Disconnect** clears the provider key.
- Chrome internal pages, the Web Store, PDFs with restricted viewers, iframes, shadow roots and controls with no accessible name can be unavailable. Discovery keeps up to 200 visible controls and headings plus 320 distinct headlines. The map favors simple alphabetic paths and selected section queries or hash routes. A separate check allows confirmed opening of readable article paths, including dated permalinks. The article index skips pages with query strings, fragments and sensitive or unsupported paths. Some sites will support highlighting only.

## Build and test

Run from the repository root with Node 24, npm and Chromium. Packaging uses `curl` and `zip`. Install the model dependencies for either edition.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test
npm run package:extension
npm run test:extension
```

The standard output is `dist/extension/` and `portable/Tiny-Guide-Chrome.zip`. Use `npm run build:extension` to skip the ZIP.

```sh
npm run package:kev
npm run test:kev
```

Both builds fetch pinned model files and license notices, verify their SHA-256 digests and cache them under `portable/kev-cache/`. The Kev build writes `dist/extension-kev/` and `portable/Tiny-Guide-Kev.zip`. The bundles contain all executable code, workers, WASM and weights.

The [fixture](../tests/extension-fixture.js) serves the built files and standalone test sites on separate loopback origins with the extension’s content security policy. It simulates Chrome grants, events, injection and storage. TinyASR uses a simulated microphone with recorded audio. MiniLM and Kev run real local inference. OpenRouter is mocked. These tests do not verify Chrome’s native toolbar, permission prompts or isolated world. A final smoke test in unmanaged Chrome should include switching tabs while listening, opening a second origin, reloading the destination and denying the mic.
