# Tiny Assistant for Firefox · 0.10.0

## Listing fields

| Field | Draft |
| --- | --- |
| Name | Tiny Assistant |
| Language | English |
| Suggested category | Search Tools |
| Target | Firefox desktop 140 or later |
| Summary | Find a control, story or help page by voice or keyboard. Speech recognition and search run locally on sites you enable. |
| Privacy policy | https://tiny-assistant-meridian.k-324.workers.dev/privacy |
| Support | https://github.com/cevatkerim/tiny/issues |
| Source and license | https://github.com/cevatkerim/tiny · Apache 2.0 for the project, third-party notices in the package |

## Description for addons.mozilla.org

Describe the button or page you need. Tiny Assistant highlights a match so you can review it and decide where to go. Type in the on-page bar or choose Talk to Tiny, then Start speaking in the voice window.

On a news page, try “Show me something about spacewalks.” Choose Open article to read the match. On an enabled site, Tiny also remembers eligible page paths and visible labels for the session so you can find controls you saw earlier.

Try “Go back”, “Go forward”, “Reload”, “Zoom in”, “Reset zoom” or “Scroll down” in English, or the same commands in German, French, Spanish, Italian or Turkish. After reviewing a highlight, say or type “Click it” within 20 seconds to activate an eligible target once. “Right click” requests the site’s own menu. Sites can ignore clicks or respond by changing data.

“Take a screenshot” opens a local preview of the visible tab. Check for private details before choosing Save PNG or Close. Tiny never uploads or automatically saves the image.

Turn on Search by meaning to find details inside pages as you browse. You can save the local index for seven days or clear it in Debug. Prefetch linked pages is a separate option for trusted sites. It requests eligible pages from the same site so you can search inside them before opening them. The site sees these requests, which omit cookies. Checks can miss action links.

Choose from 73 languages under Spoken language. English, Russian and Ukrainian are built in, with optional Auto-detect between them. Others download once from Hugging Face after you agree. Speech recognition and search run in Firefox on your device. For short commands, a fixed language works best. Say the words on the page. Semantic search works best in English. Tiny does not translate. No account or API key is needed. The Firefox add-on has no cloud matching service. Keep secrets out of typed commands because websites may observe keystrokes.

Use the toolbar popup to enable Tiny on a website. Uncheck Remember this site first for one-tab use, or allow the requested site access to bring the bar back. Use Alt+Shift+S to reveal the bar. Voice and Debug open separate extension windows. Private browsing and browser-restricted pages are unavailable.

## AMO disclosure and permission notes

- The add-on ID is `tiny-assistant@cevatkerim.github.io`. Confirm ownership and continuity before creating a new item. The Firefox manifest uses `incognito: not_allowed` and `data_collection_permissions.required: ["none"]`. There is no OpenRouter connection, API key form, advertising or analytics. Speech, command matching and page indexing run locally.
- Choosing a language that isn’t built in offers a download of its TinyASR model from Hugging Face. Nothing is requested until the user selects **Download & speak**. The file is checked against a pinned SHA-256 digest, used as data and can be deleted in the popup. The request sends no audio, page data, cookies or referrer.
- Users can opt into same-origin prefetch. The website receives the path and ordinary connection metadata such as an IP address. The add-on omits credentials, cookies and referrers, rejects redirects and does not send the search query, transcript or index with these reads. Opening links also makes normal browser requests. Explain this to reviewers. Confirm the treatment of these requests under [Mozilla’s data transmission definitions](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) and [add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) before certifying the manifest. The declaration is not a claim that the browser makes no requests.
- `activeTab` identifies the site after a toolbar click and allows a visible-tab screenshot on explicit request. `scripting` runs the packaged bar, reads eligible labels and page text, scrolls and sends requested click or context menu events to revalidated highlights. `storage` keeps session maps and indexes and user-selected site preferences. Optional HTTP and HTTPS host access lets a user remember a specific host. The extension also checks the exact origin. The browser asks separately for microphone access after **Start speaking**.
- Link the [privacy policy](PRIVACY.md) and supply its text if the portal asks for it. Verify the publisher’s support contact, data handling and account settings. Include the matching source archive and build steps in the reviewer submission because the ZIP contains bundled JavaScript and WebAssembly. Retain the dependency notices and model provenance.

## Rebuild the Firefox package

Upload `Tiny-Assistant-Firefox.zip` to [Mozilla Add-ons](https://addons.mozilla.org/en-US/developers/) and supply `Tiny-Assistant-Firefox-source.zip` separately for source review. Neither archive is signed. Extract the source archive, open a terminal in its root and run these commands on Linux with Node.js 24, npm, curl and zip.

```sh
npm ci --ignore-scripts
npm ci --prefix extension/kev --ignore-scripts
npm run package:firefox
```

Compare `dist/extension-firefox/` with the extracted upload. ZIP timestamps may vary. Both npm lockfiles are included. Vite bundles the sources in `extension/`, `engine/`, `widget/` and `src/`. The Firefox build uses the dependency tree under `extension/kev` for Transformers.js and ONNX Runtime. It excludes the Kev model.

The build checks the prebuilt TinyASR WebAssembly and speech models in `public/` against `scripts/check-assets.js`. Upstream is [TinyASR at revision 82df8aa](https://github.com/dkaraush/tinyasr/tree/82df8aaa266baacd80f54f80459028dd24e55b31). The build fetches pinned MiniLM weights from Hugging Face and ONNX Runtime notices from GitHub, with checksums in `engine/model-manifest.js` and `extension/kev/build.js`. See `docs/LICENSING.md` for provenance. Only the build needs those downloads.

## Reviewer walkthrough

1. Use a regular Firefox desktop window. No credentials or paid service are needed. Navigate to https://tiny-guide-reading-room.k-324.workers.dev/ and click the toolbar icon. Uncheck **Remember this site**, then turn on **Enable on this site**.
2. Select the keyboard icon in the bar, enter “Find dental insurance” and press Enter. The dental story is highlighted. Choose **Open article** to navigate.
3. Return to the magazine. Enable **Search by meaning** in the popup. **Open debug panel** opens a separate window. Wait for five indexed items. In the original page’s bar, type “astronauts fixing a cooling failure.” The spacewalk story should be highlighted.
4. Choose **Talk to Tiny**. In the separate window, verify the host and choose **Start speaking**. Grant microphone access. Say “Highlight Search” and pause or click **Finish**. The result appears on the original page. **Cancel** also closes the voice window.
5. To test prefetch, open https://tiny-guide-reading-room.k-324.workers.dev/help in that tab and turn on **Prefetch linked pages**. When Debug shows nine ready, enter “How do I recover a deleted file?” Expect **Version history**.
6. On the magazine homepage, type “Scroll down” and “Scroll to top.” Try “Highlight Search,” then “Click it” within 20 seconds. Check “Take a screenshot” and choose **Close** in the preview. If access is denied, click Tiny’s toolbar icon in the same tab and retry.
7. Disable prefetch, clear the site index and map in Debug, then disable Tiny in the toolbar popup. Revoke any saved site and microphone permissions.

## Firefox screenshots and validation

The [bar](assets/firefox/01-voice-bar.png), [spacewalks result](assets/firefox/02-spacewalks.png) and [dental insurance result](assets/firefox/03-dental-insurance.png) show the extension in Firefox on a local copy of Meridian. The temporary test extension preauthorized only the loopback host. The page script, input, highlighting and reload behavior used the built extension. Before publishing, verify the walkthrough above with the uploaded package and real browser prompts.

The desktop package passed `web-ext lint` with six warnings. One concerns the Android version, four flag HTML assignments in bundled templates, and one flags ONNX Runtime’s dynamic module import. The extension sets the WASM path to the packaged directory and disables remote models. Review those warnings again when dependencies change.
