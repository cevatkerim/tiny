# Tiny Assistant for Chrome 0.5.0

Speak or type in a small bar on the page to find a control, highlight a headline or search guides by topic. The site needs no widget. Tiny Assistant is an unpacked Manifest V3 extension for desktop Chrome 116 or later.

## Install one edition

| Full download | Included on-device matching |
| --- | --- |
| `Tiny-Assistant-Chrome.zip` | Word matching and MiniLM search. Start here for articles and navigation. |
| `Tiny-Assistant-Kev.zip` | Adds Kev Browser Use 0.6B for matching paraphrases to controls. Its first command can take several seconds. |

Both editions include TinyASR. The model weights stay on your device. No API key is required.

1. Extract the full ZIP into a folder you can keep. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Pin **Tiny Assistant** from Chrome’s Extensions menu. Open a regular HTTP or HTTPS website, click the toolbar icon and turn on **Enable on this site** in the popup.
3. Close the popup. The assistant appears at the bottom of the page. You can leave the debug side panel closed.

The toolbar click grants [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) access to the current tab on that origin. Click again for a new tab or origin. The extension requests no permanent host permissions. Each protocol, hostname and port has separate site preferences for the Chrome session.

### Update from 0.4.0

1. Use the update for your installed edition, either `Tiny-Assistant-Chrome-0.4.0-to-0.5.0.zip` or `Tiny-Assistant-Kev-0.4.0-to-0.5.0.zip`. For other versions or a change of edition, use the full download.
2. Close the side panel and extension popup. Extract the update and **merge its contents into the existing 0.4.0 folder** that contains `manifest.json`. Replace matching files, add new files and preserve the folder structure. Keep every other file, including all models and runtimes.
3. At `chrome://extensions`, click **Reload** on the existing extension card and check that it shows **Tiny Assistant** version **0.5.0**. Refresh the website tab, click the toolbar icon and enable the site again.

## Use the on-page bar

- **Show the bar.** Move the pointer to the bottom center, tap the gold handle or press **Alt+Shift+S**. The shortcut focuses the bar. Choose **On hover**, **Always** or **Manually** in the popup or under **Assistant settings** on the bar. You can also change idle dimming and suggestions there.
- **Speak.** Choose **Talk to Tiny**. The first time, choose **Allow microphone** in the extension tab, return to the site and tap again. Watch the words appear, then pause or select **Finish now**. Each new command starts with a tap.
- **Type.** Use this on trusted sites. The host page may observe keystrokes, so keep secrets out of typed commands. Select the keyboard icon, enter a command and press **Enter**. Try “Highlight search” or “Where is pricing?” With the bar focused, **Esc** closes the current view, cancels a command, dismisses a result or minimizes the bar.
- **Navigate.** Try “Find an article about cars.” Use the arrows or say “Next article” to review matches. Confirm with **Open article**, **Open page** or **Open link**. An explicit command such as “Open Products” can go directly to a unique, eligible same-site navigation link with that exact name. Model choices alone only highlight results.

Tiny rechecks the page and target before acting. It never submits forms, types into the site or clicks arbitrary buttons. Chrome internal pages, restricted viewers, frames, shadow roots and some scripted controls may be unavailable.

## Search inside unopened pages

1. Open [Meridian news](https://tiny-guide-reading-room.k-324.workers.dev/), enable Tiny Assistant and switch on **Search by meaning** in the toolbar popup. Tiny indexes loaded headlines, previews and supported pages as you visit them. Try “Show me something about spacewalks” to find **Two spacewalks to keep a station cool**.
2. Leave the story unopened. On a fresh index, try “Find the story about torn gloves.” That detail appears only inside the story. Turn on **Prefetch linked pages**, wait for the direct links to finish in **Debug → Prefetch**, then repeat the command.
3. On [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help), try “How do I recover a deleted file?” after indexing. Look for **Version history**.

**Only enable prefetch on sites you trust.** The active tab checks up to 20 direct links per page, one at a time. Choose **Index next** in Debug for another batch. The site sees these requests and they use bandwidth. Tiny never follows links from fetched pages. Turning prefetch off stops pending reads and removes entries collected only through prefetch.

[Link rules](../engine/page-links.js) screen out forms, suspicious paths, query strings and likely actions. A [local MiniLM check](../engine/prefetch.js) can veto more links. Tiny rechecks the live link and requests same-origin HTML without credentials, cookies, referrers or redirects. It reads the response without running its scripts. The checks can miss actions, especially outside English. Only the server determines whether a GET changes data. Private, oversized, indexing-restricted and JavaScript-only pages may be skipped.

## Inspect decisions in Debug

Try the [action check demo](https://tiny-guide-reading-room.k-324.workers.dev/checks). After enabling prefetch, open **Prefetch → Actions** to compare explicit labels like “Order now” with requests like “Count me in”. Choose **Model** under **All checks** to see links evaluated by MiniLM. The log shows the current page and up to 160 extra rule skips from the first 800 anchors. Sensitive labels and unsafe addresses are hidden.

Choose **Open debug panel** in the toolbar popup or **Debug panel** in the bar’s settings. The side panel is for diagnostics. Commands and local search run independently of it.

| Tab | What to check |
| --- | --- |
| **Prefetch** | Search and filter links by outcome or check. **Actions** isolates suspected actions. Expand a row for the reason and, when scored, the nearest action example. Cosine similarity ranges from −1 to 1. Scores of **0.50 or higher** block prefetch. Lower scores still require all other checks to pass. |
| **Commands** | Review transcripts, estimated speech-to-result latency, search time, provider calls and reported charges. Adjust **Silence delay** for the next turn. |
| **Page** | Inspect available labels and select one to highlight it. Use **Rescan page** if the site changes. |
| **Index** | Inspect searchable titles, manage the saved copy or choose **Turn off & clear**. |
| **Map** | Review visited pages and **Saved controls and headings**. Turn off **Remember controls** to pause updates or choose **Forget map** to erase the site’s entries. |

The Kev edition has a **Use Kev** switch. To try optional paid matching, open **AI matching settings** in Debug. OpenRouter can receive your command and up to 32 short page labels. Audio, the index, saved map and page passages stay local. The provider connection lasts only while Debug is open on the same tab and site. Closing Debug, switching tabs or sites, or choosing **Disconnect** clears the key. [Compare Kev and Jev](../engine/jev-options.md).

## Storage and privacy

- **Session.** Restarting Chrome or reloading the extension clears site activation, display preferences, prefetch permission, maps and session indexes. A map holds up to 20 routes with 32 labels each. Debug keeps the latest 50 commands in memory until cleared or the tab or site changes. Tiny discards audio after recognition.
- **Search.** Tiny keeps up to six site indexes, each with up to 160 pages. Entries include titles, paths, source flags, content fingerprints and compact numeric embeddings. Tiny discards raw passages after encoding. These records can reveal reading interests.
- **Optional saved copy.** Turn on **Keep index for 7 days** in the popup or **Debug → Index**. Tiny saves this site’s index in the extension’s local IndexedDB. It expires seven days after the last write and is pruned on the next cache access. After a restart, activating the site restores search from an unexpired copy. **Prefetch stays off** until you enable it again. Persistent caching is unavailable in Incognito.
- **Erase data.** Switching off **Keep index for 7 days** deletes the saved copy while keeping session search active. **Turn off & clear** removes both copies. Disabling the bar alone leaves saved data in place. Clear the index and map before changing accounts on a shared device.

## Build and test

Run from the repository root with Node 24, npm and Chromium. Packaging also uses `curl` and `zip`.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test
npm run package:extension
npm run test:extension
npm run package:kev
npm run test:kev
```

The two editions build into `dist/extension/` and `dist/extension-kev/`. Full ZIPs go to `portable/`. The build verifies pinned model files and license notices and caches them under `portable/kev-cache/`.

The [browser fixture](../tests/extension-fixture.js) simulates Chrome grants and a microphone, runs local models and mocks OpenRouter. Also check the native toolbar, permission prompts, tab changes and site changes in desktop Chrome.
