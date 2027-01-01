# Tiny Guide for Chrome

Open the side panel on a regular web page, then use speech or text to find a story, heading, field, link or button. The site needs no widget or page map. This is an unpacked Manifest V3 prototype for desktop Chrome 116 or later.

## Install one edition

1. Extract the ZIP into a folder you can keep. The folder should contain `manifest.json`.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select that folder.
3. Pin **Tiny Guide** from Chrome’s Extensions menu. Open a normal HTTP or HTTPS website and click the toolbar icon to grant access to that tab.
4. Type a command or select **Talk to Tiny**. Allow microphone access for the extension. If Chrome blocks the prompt, choose **Set up mic** to grant it from an extension tab, return to the site and click the toolbar icon again.

| Package | Matching on this device | When to use it |
| --- | --- | --- |
| Tiny-Guide-Chrome.zip | English words and synonyms | Start here for quick navigation. |
| Tiny-Guide-Kev.zip | Optional Kev Browser Use 0.6B in a separate worker | Try paraphrases offline. Uncheck **Use Kev on device** to compare with word matching. The first inference loads a large model and can take several seconds. |

Both editions package TinyASR and run without a key. The settings gear enables optional paid matching through OpenRouter. Connecting a provider replaces the on-device matcher for model requests. Disconnect to return to local mode. More about [Kev and Jev](../engine/jev-options.md).

To update an existing unpacked installation, replace the files in the folder Chrome already uses, click **Reload** on the Tiny Guide card at `chrome://extensions`, refresh your site and reopen the side panel. The small Kev 0.1.0 to 0.2.0 update contains only the changed files. Copy them into the existing Kev folder and keep the original model and runtime files.

## Find articles by topic

On a news page, try “Find an article about cars” or “Show me the space walks story.” Tiny looks through the loaded headlines, including stories below the fold. It matches plural forms, selected related words and readable section names. If several stories match, use the arrows or say “Next article” or “Previous article.” **Open article** follows an eligible same-site link after checking the target again. Saying “Open Cars” can still open a uniquely named navigation section.

Clear topic matches work locally in both editions, even with Kev or OpenRouter enabled. For an unresolved story request, the selected model can choose from a shortlist of headlines. **Debug** shows the local match count and, when Kev runs, its shortlist. Only content already loaded on this page is searched. Scroll to load more stories and ask again. The extension does not crawl the site, fetch article bodies or save the article index to your site map.

## Try a few commands

- Pick a label under **On this page**. Tiny scrolls there and draws a temporary outline. Press Escape on the page to dismiss it.
- Say “Highlight search” or “Where is pricing?” Substitute a label that actually exists on your page. Select **Open link** to follow an eligible result.
- Say “Open Products” or “Go to Help” for a unique matching navigation link. Tiny can open it directly when the link has an eligible same-origin URL. A model selection alone can only highlight an element.
- Visit several pages with the panel open. Open **Site map** and expand **Saved controls and headings**. Choose a saved control to revisit its page and highlight it. From another page, ask for a previously seen control. **Open and highlight** confirms the suggested move.
- Use **Debug** to inspect command latency, tune silence detection, and inspect any OpenRouter calls and charges. The Kev edition shows local model load and inference separately. No API charge applies to local work.

If a site changes after loading, press the rescan button. Spoken and typed commands scan again before matching. The page script rechecks the exact document, element and label before highlighting or following a link. It never submits forms, types into the page or activates arbitrary buttons. Eligible navigation uses the link URL, so sites that rely on click handlers may need a manual click.

## Access, memory and privacy

- The toolbar gesture grants [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) on one tab. A new origin requires another click. The extension requests no permanent host permissions. The [side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) handles microphone access and matching. An isolated script inspects the main document when requested.
- The extension observes visits while the panel is open and authorized. There is no background crawl. [Chrome session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session) holds up to 20 visited routes per origin with up to 32 short names per route. Revisiting replaces the previous snapshot. The oldest maps expire as more sites are added. Restarting Chrome or reloading the extension clears the maps.
- Uncheck **Remember visits this session** to pause learning for a site. Choose **Forget map** to erase the current site’s entries. If learning stays enabled the next visit or rescan can add the page again. Maps are scoped to the site origin, so clear the map before changing accounts on a shared computer.
- The map skips complex or sensitive-looking URLs and labels. These filters are heuristic. A public-looking heading could still identify a person. The extension avoids form values, raw page bodies and credentials. It does not retain audio. The debug log lives in panel memory and resets on tab or site changes.
- In online mode, the command and up to 32 short labels from the current page can go to OpenRouter. The provider receives no cached map, audio or page URLs. Avoid online matching on sensitive sites. A tab or site change, closing the panel or **Disconnect** clears the provider key.
- Chrome internal pages, the Web Store, PDFs with restricted viewers, iframes, shadow roots and controls with no accessible name can be unavailable. Discovery keeps up to 200 visible controls and headings plus 120 distinct headlines. The map favors simple alphabetic paths and selected section queries or hash routes. A separate check allows confirmed opening of readable article paths, including dated permalinks. Some sites will support highlighting only.

## Build and test

Run from the repository root with Node 24, npm and Chromium. Packaging also uses the `zip` CLI.

```sh
npm ci
npm run package:extension
npm run test:extension
```

The standard output is `dist/extension/` and `portable/Tiny-Guide-Chrome.zip`. Use `npm run build:extension` to skip the ZIP.

```sh
npm ci --prefix extension/kev --ignore-scripts
npm run package:kev
npm run test:kev
```

The optional build uses curl to fetch pinned model files and license notices, verifies their SHA-256 digests and caches them under `portable/kev-cache/`. It writes `dist/extension-kev/` and `portable/Tiny-Guide-Kev.zip`. The bundles contain all executable code, workers, WASM and weights.

The [fixture](../tests/extension-fixture.js) serves the built files and standalone test sites on separate loopback origins with the extension’s content security policy. It simulates Chrome grants, events, injection and storage. TinyASR uses a simulated microphone with recorded audio. Kev runs real local inference. OpenRouter is mocked. These tests do not verify Chrome’s native toolbar, permission prompts or isolated world. A final smoke test in unmanaged Chrome should include switching tabs while listening, opening a second origin, reloading the destination and denying the mic.
