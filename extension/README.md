# Tiny Assistant browser extension 0.10.0

Speak or type in a small bar on the page to find a control, highlight a headline or search guides by topic. The site needs no widget. Install the Manifest V3 extension in desktop Chrome 116 or later or [try Firefox or Safari](#firefox-and-safari).

![The Chrome extension suggesting stories on Meridian](../docs/images/voice-bar.png)

[Try the embedded version without installing](https://tiny-assistant-meridian.k-324.workers.dev/). For the extension walkthrough below, use [Meridian without the widget](https://tiny-guide-reading-room.k-324.workers.dev/) so only one bar appears.

## Install one Chrome edition

Download one edition from the latest [GitHub release](https://github.com/cevatkerim/tiny/releases/latest) or [build it yourself](#build-and-test). GitHub’s automatically generated **Source code** archives need a build step.

| Full build | Included on-device matching |
| --- | --- |
| [Tiny-Assistant-Chrome.zip](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Chrome.zip) | About 58 MiB. Word matching and MiniLM search. Start here for articles and navigation. |
| [Tiny-Assistant-Kev.zip](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Kev.zip) | About 370 MiB. Adds Kev Browser Use 0.6B for matching paraphrases to controls and suggesting [WebMCP tools](#use-a-sites-webmcp-tools). The first model request can take several seconds. |

Both editions include TinyASR. The model weights stay on your device. No API key is required.

1. If using a ZIP, extract it into a folder you can keep. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Pin **Tiny Assistant** from Chrome’s Extensions menu. Open a regular HTTP or HTTPS website, click the toolbar icon and turn on **Enable on this site** in the popup.
3. Close the popup. The assistant appears at the bottom of the page. You can leave the debug side panel closed.

### Verify the download

Compare the SHA-256 digest of your ZIP with the corresponding line in **SHA256SUMS.txt** on the same release. Run the command for your system in the downloads folder. Substitute the Kev filename if needed.

| Platform | Command |
| --- | --- |
| macOS | `shasum -a 256 Tiny-Assistant-Chrome.zip` |
| Linux | `sha256sum Tiny-Assistant-Chrome.zip` |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 .\Tiny-Assistant-Chrome.zip` |

### Update an existing installation

Download and extract the full ZIP for the same edition. Close Debug and the popup, then replace the contents of the old extension folder with the new files. Keep the same folder path and Chrome profile to retain extension storage. Choose **Reload** in `chrome://extensions`, check the version and refresh open site tabs. Chrome does not automatically update unpacked installations.

## Firefox and Safari

These unsigned desktop test builds include TinyASR and MiniLM. Safari also offers an experimental [Kev edition](#try-kev-in-safari). Use an ordinary browsing window. Private browsing is disabled.

- **Firefox 140 or later** — Extract `Tiny-Assistant-Firefox.zip` or run `npm run build:firefox`. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, then select `manifest.json` in the extracted folder or `dist/extension-firefox/`. [Firefox removes temporary add-ons on restart](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/). This build has local matching only, with no OpenRouter connection or API key setting.
- **Safari 18.4 or later on macOS** — [Download the Safari ZIP](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Safari.zip). Temporary testing needs no Xcode or Apple Developer Program membership.
  1. In **Safari → Settings → Advanced**, enable **Show features for web developers**.
  2. In **Settings → Developer**, choose **Add Temporary Extension…** and authenticate if prompted.
  3. Select `Tiny-Assistant-Safari.zip` or `Tiny-Assistant-Safari-Kev.zip`. If Safari already unzipped it, select the folder containing `manifest.json`. For a local build, select `dist/extension-safari/` or `dist/extension-safari-kev/`.
  4. Check **Settings → Extensions → Temporary** to enable or reload Tiny. [Safari removes the extension after 24 hours or when you quit Safari](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension#Temporarily-install-a-web-extension-folder-in-macOS-Safari), whichever comes first.

Open a website and select the Tiny Assistant toolbar icon. Turn on **Enable on this site**. Uncheck **Remember this site** for one-tab access. Site permissions and saved indexes can expire when the browser removes a temporary extension.

**Open debug panel** opens a separate window. **Talk to Tiny** opens a voice window showing the target host. Choose **Start speaking**, allow the microphone, then pause or choose **Finish**. The command applies only to the same active document. Cancel or close the voice window to stop recording. Browser or system microphone restrictions can prevent voice capture. The keyboard button works without microphone access.

The following walkthrough uses Chrome. Firefox and Safari run local search in a nonpersistent event page, so the browser can suspend it between commands. Reopen Debug to reconnect after suspension.

### Try Kev in Safari

Disable other Tiny editions before testing **Tiny Assistant · Kev**. Use the [Safari Kev ZIP](https://github.com/cevatkerim/tiny/releases/latest/download/Tiny-Assistant-Safari-Kev.zip) (about 370 MiB) in the temporary installation steps above. The standard Safari ZIP excludes Kev.

1. Enable Tiny on [Meridian without the embedded bar](https://tiny-guide-reading-room.k-324.workers.dev/). Leave OpenRouter disconnected and **Search by meaning** off for this test.
2. Open **Debug → Commands**. With **Use Kev** checked, type **“Search”**. The direct match should highlight Search without loading Kev.
3. Type **“I want to look up keywords”** twice. Both should highlight Search without opening it. Look for **Kev evaluated** and the **Kev shortlist**. Check for zero provider calls. Use **Talk to Tiny → Start speaking** to repeat the test by voice.
4. Record the Mac model, macOS and Safari versions. Compare **Load Kev**, **Kev · on device** and total latency between the first and second requests. For voice, also record the silence delay and ASR finish time. Check microphone prompts, cancellation and memory use.
5. Close Debug and retry after idle. Turn off **Use Kev**, close Debug and verify it stays off after background suspension in the same browser session. Try the [web app toolbar checks](#test-a-web-app-toolbar) by voice and keyboard without refreshing. Share timings and outcomes only, omitting private labels and screenshots.

The bundled Kev 0.6B model runs in a local WebAssembly worker. Without cross-origin isolation it uses one thread. The first decision can take tens of seconds, including after Safari suspends the background page. Turn off **Use Kev** to release the worker. [WebKit measurements](../engine/jev-options.md#what-we-measured) use simulated extension APIs. Native macOS testing is pending.

## Web app navigation

Tiny checks the current page again on each command. A matching control name takes priority over an old page in the site map or a headline containing the same word. Common unread counts in a toolbar can change without changing the name. Short label matches skip Kev, semantic search and OpenRouter, even with those options enabled.

| What you say | What to expect |
| --- | --- |
| “Notifications” or “Show me the Notifications tab” | Tiny highlights the control. Choose **Open link** to follow an eligible destination. For repeated matches, use the arrows to check the other controls. |
| “Where can I see my messages?” | Tiny looks for **Messages**, **Messaging** or **Inbox**. A toolbar takes priority over a floating chat launcher with the same label. |
| “Where can I see my notifications?” | Tiny checks the toolbar for **Notifications** or **Alerts**, including captions below icons and unread badges. |
| “Open Notifications” | Tiny follows a unique, eligible same-site navigation link with that name. For a highlighted button or tab, review it first, then try “Click it.” |
| “My posts” or “Where can I see my posts?” | Tiny looks for the whole label, including **My**, on the current page. It can outline a visible filter without applying it. |
| “Where can I find my invoices?” | Tiny highlights the **Invoices** control on the current page, even with no pages in the search index. |
| “Find an article about notifications” | Tiny searches headlines and, if enabled, indexed content. |
| “Politics” | On a news page, Tiny prefers a single visible, verified Politics navigation link over stories from that section. Check for **Open link** before saying “Click it”. |
| “Highlight the Politics link” or “Find an article about politics” | Ask for the link to target the menu, or for an article to browse stories. **Open article** identifies a story result. |

If Tiny hears only a hesitation or an unfinished phrase such as “Um, let me…” and finds no matching control, it clears the highlight and asks you to repeat the label. Check **Debug → Commands** for the transcript or type the label in the bar.

### Test a web app toolbar

1. Open a web app, enable Tiny on that site and choose **Open debug panel → Controls**. No model, API key, content indexing or prefetch setting is required for label matching.
2. On LinkedIn, try **Messaging** in the **Found** search box. Check which row belongs to navigation and which belongs to the floating chat panel. Select a row to outline the control without clicking it.
3. In the on-page bar, type or say **“Where can I see my messages?”** and **“Notifications.”** The selected control gets a gold outline. The **Controls** view marks the selected row. **Commands** shows the final transcript, local match count and timing.
4. Open **Notifications** using the site's navigation. Without refreshing, try **“My posts”** when the filters appear. The old outline should clear and the new one should surround the filter. Select the filter yourself to apply it.
5. If a target is missing, switch to **Skipped**. Search by label, role, area or reason. Clear the search to see entries with withheld labels. Private, hidden or invalid labels can have a reason without showing the original text. A control that the browser has not rendered will have no row.

To test a route change, ask for **Messages**, click the highlighted **Messaging** link and try **Notifications** from the inbox without reloading. The bar should keep accepting both typed and spoken commands, even with Debug closed.

<p>
  <img src="../docs/images/controls-found.png" width="300" alt="Controls view showing the selected Messaging link and its alternate Inbox label">
  <img src="../docs/images/controls-skipped.png" width="300" alt="Skipped controls showing disabled, external and private entries">
</p>

Tiny checks short captions, explicitly associated static labels, icon descriptions and common unread counters. When an app has both a primary **Messaging** link and a floating **Messages** button, a destination query prefers the visible toolbar. In **Debug → Page**, **local label** means Tiny found the visible name inside a native link or button. Check the outline, then try “Click it”. For **highlight only**, use the site control yourself. Only an explicit navigation command naming a unique, eligible destination can open it directly.

The control index lives in memory for the active document. It covers the main page, open shadow roots and accessible same-origin frames. Cross-origin frames, closed shadow roots, protected regions, covered controls and unmounted items can be unavailable. A bounded scan prioritizes navigation and reports when it reaches its limit. The scan time in **Controls** covers the control pass alone. Tiny refreshes on each new command and watches for changes while the Controls view is idle. Choose **Rescan page** after a layout change or to replace a snapshot you are inspecting.

Tiny uses existing site access. It never requests debugger access. Extra captions and alternate names, skip details and element references stay out of provider prompts, saved maps, content indexing and prefetching. Ordinary page labels can still appear in the session map and in optional cloud matching, as described below.

### What the site can affect

Chrome runs the page adapter in an [isolated world](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#work_in_isolated_worlds). The bar uses a closed shadow root, and the extension keeps speech processing and provider settings in its own context. After an in-app transition Chrome can report the URL at which the script first ran. Tiny checks the sender's origin and the current authorized tab, document and URL before accepting a command.

The bar shares the page's document. A site can remove or cover it, move focus or observe keyboard events. Keep passwords and API keys out of the bar. Enter an optional provider key only in the extension's Debug settings. Tiny retries missed display updates without repeating the command. If the bar loses its connection after an extension update, reload the site once.

## Spoken language

Enable the site, then open the toolbar popup or the gear on the bar. Under **Spoken language**, choose a language. **English** (default), **Russian**, **Ukrainian** and **Auto-detect** are built in. Everything under **Download on first use** comes from [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR): 73 languages in total, some with a choice of script or dialect. The choice applies to your next voice command. **Remember this site** keeps it for future visits to that origin.

<img src="../docs/images/spoken-language.png" width="328" alt="Tiny Assistant with Auto-detect selected and English as the fallback language">

### Download a language

The first time you choose **Talk to Tiny** in a new language, Tiny shows the size (30 to 40 MB) and waits for you to choose **Download**, or **Download & speak** in the Firefox and Safari voice window. Related languages share a file, so Spanish also brings Italian and Portuguese. Tiny fetches a [pinned version from Hugging Face](../engine/languages.js), checks its SHA-256 digest and keeps it in the extension’s storage. Your speech is still processed on your device. To remove the files, open the toolbar popup and choose **Delete downloaded languages**. If the browser clears them, Tiny asks again.

### What works in each language

| Feature | Support |
| --- | --- |
| Say a label or words from a headline | Every language, including scripts without spaces such as Chinese, Japanese and Thai. Words must match the page. Small differences in word endings are accepted. |
| Requests such as “Busca el artículo sobre…” or “Ayarlar'ı aç” | Common phrases in [about 40 languages](../engine/phrases.js). They highlight a match. In other languages, say the label or topic alone. |
| [Filling in a form](#fill-in-a-form) | English and 41 more languages, listed below. |
| Opening links, clicking, scrolling and other [browsing commands](#browsing-commands) | English, German, French, Spanish, Italian and Turkish. |
| [Hands-free site tools](#hands-free-site-tools) and voice replies | English in Chrome Standard and Kev with experimental WebMCP support. |
| Search by meaning, Kev and intent matching | Work best in English. |
| Auto-detect | English, Russian and Ukrainian only. |

Recognition quality varies. See the [TinyASR benchmark](https://dkaraush.github.io/tinyasr/benchmark.html) for your language.

### Auto-detect

For short commands like “Search”, pick a fixed language. For **Auto-detect**, set **If unsure, use** to the language you speak most often. Tiny starts with that language and checks the speech on your device. If the detector picks another language, Tiny transcribes the audio again and replaces the draft. It uses one language per command. Short or noisy speech can lead to a wrong guess.

Open **Debug → Commands** and expand a voice command to check the language, whether the fallback was used and how long detection took. TinyLID adds about 3.7 MiB to the extension download. Only Auto-detect loads the detector and holds up to the first 20 seconds of audio in memory for a possible correction. Tiny saves no recording.

Try “Найди кнопку Поиск” for a Russian **Поиск** button or “Знайди статтю про супутник” for a Ukrainian headline containing **супутник**. Tiny can match visible Cyrillic words. It does not translate, and semantic search and intent matching work best in English.

## Remember a site

The toolbar click gives Tiny [temporary access](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) to the current tab. The popup tells you which host you are choosing. Tiny does not inject a script until you enable it.

| Goal | What to do |
| --- | --- |
| Show the bar on return | Leave **Remember this site** checked when enabling. Approve Chrome’s prompt for this host. Activate a different tab on the same origin or restart the browser. The bar returns with your visibility, dimming and suggestion choices. |
| Use Tiny once | Uncheck **Remember this site** first, or decline the Chrome prompt. Access lasts for this tab while you stay on the origin. Incognito only supports temporary activation. |
| Restore search results after a restart | Enable **Search by meaning** and **Keep index for 7 days**. Tiny loads any unexpired copy when the site activates, including when you activate it manually. Prefetch stays off after restart. |
| Keep working without future automatic access | Uncheck **Remember this site** while enabled. Tiny keeps the current tab active and removes its saved preference. |
| Stop using Tiny on this site | Turn off **Enable on this site**, or choose **Disable on this site** in the bar. This removes automatic access. To also erase the search index and map, clear them in Debug before disabling. |

Chrome’s [optional host permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions) allow a scheme and hostname across ports. Tiny additionally checks the **exact origin**. Enabling `https://docs.example.org` leaves `http://docs.example.org`, `https://docs.example.org:8443` and `https://shop.example.org` disabled. Tiny releases the Chrome permission when the last saved origin sharing it is removed. You can also revoke access through Chrome’s extension settings.

The service worker follows the active tab in the focused window. Switching tabs stops any microphone session and releases the previous overlay. Selecting a remembered tab restores it. Saving a site does not start recording, send a command, enable prefetch or store a provider key.

## Use the on-page bar

- **Show the bar.** Move the pointer to the bottom center, tap the gold handle or press **Alt+Shift+S**. The shortcut focuses the bar. Choose **On hover**, **Always** or **Manually** in the popup or under **Assistant settings** on the bar. You can also change idle dimming and suggestions there.
- **Speak.** Choose **Talk to Tiny**. The first time, choose **Allow microphone** in the extension tab, return to the site and tap again. Watch the words appear, then pause or select **Finish now**. Each new command starts with a tap.
- **Type.** Use this on trusted sites. The host page may observe keystrokes, so keep secrets out of typed commands. Select the keyboard icon, enter a command and press **Enter**. Try “Highlight search” or “Where is pricing?” With the bar focused, **Esc** closes the current view, cancels a command, dismisses a result or minimizes the bar.
- **Navigate.** Try “Find an article about cars.” Use the arrows or say “Next article” to review matches. Confirm with **Open article**, **Open page** or **Open link**. An explicit command such as “Open Products” can go directly to a unique, eligible same-site navigation link with that exact name. Model choices alone only highlight results.

Tiny rechecks the page and target before acting. If the feed updates while you review a link, Tiny can still open the original, unchanged link. If the site replaces the target, ask again. Chrome internal pages, restricted viewers, frames, shadow roots and some scripted controls may be unavailable.

### Use a site's WebMCP tools

A wrench appears when a site you enabled registers tools with a compatible browser. Select it or say **“Site tools”**. Choose a tool, check the host, read the description, edit the arguments and press **Run tool**. This manual review is the default. You can also type a tool name such as `film_details` or say “Use film details.” A website can optionally supply matching phrases that prefill the review form.

Standard and Kev first check the site’s tool names, fields, allowed values and optional phrases without loading a model. Short or ambiguous requests can offer **Review** and **Find on this page**. The second option only highlights a result. Press **Esc** to dismiss the choice.

**When Kev can help.** In the Kev edition, check that **Use Kev** is on in Debug. If an English request has no direct match, Kev can compare its meaning with tool names, short descriptions and field definitions on your device. Tiny can suggest a tool and match short text, numbers, listed choices, dates or IDs from your request to the site’s fields. Check the suggestion, correct any mistakes and choose **Run tool**. A model suggestion never runs hands-free. If Tiny misses the tool, use the wrench.

Try “Put two backpacks in my shopping basket” on the [ecommerce playground](https://trywebmcp.com/playground/ecommerce). Check for the product ID `backpack` and quantity 2. Kev chooses among the site’s registered tools and values found in your request. It can miss paraphrases or leave fields empty. Tiny skips short requests under three words for model matching, unusually large catalogs, and tools that need nested objects, arrays or sensitive fields.

For development, run `npm run package:kev` and `npm run test:kev-tools`. With a compatible Chromium, `WEBMCP_LIVE=1 npm run test:webmcp-live` also checks current registrations from Try WebMCP and Google Chrome Labs. This optional network test runs inference locally after closing each page. It never executes a prediction. Its only tool call is a fixed read of the fictional cart with networking disabled.

**Answer one follow-up.** Enable Tiny on [Soundroom](https://cevatkerim.github.io/tiny/soundroom/) and try “I’d like to find headphones.” Tiny asks “What brand and maximum price?” Answer “Apple headphones below $200.” Review all three values before pressing **Run tool**. The sample catalog should show only **Apple Drift** at $179.

- In Chrome Standard and Kev, **Listen for site tool replies** is on by default for each site. After a clear English voice request, Tiny can ask for up to two missing details and reopen the microphone once for your answer. When **Listening** appears, you have about three seconds to start speaking. A normal pause ends the answer, with an eight-second limit overall.
- Tiny can also ask about unfamiliar fields. When a local English voice is available, Tiny uses a neutral question such as “Which option should I use?” The field name stays on screen. Tiny never reads site descriptions or option text aloud.
- Type an answer and press **Enter** or **Apply** at any time. You can also edit the individual fields. Typing a command, opening the wrench or choosing between suggestions leaves the microphone off.
- To skip the voice reply, click **Cancel** on the bar. Silence leaves the review open. Turn off the switch in **Assistant settings** to skip automatic listening on this site. Soundroom and CMC Cinemas share the same site settings.

| Try saying | What to check |
| --- | --- |
| “Two seats after 8 PM for Low Tide” | At [CMC Cinemas](https://cevatkerim.github.io/tiny/), review Low Tide, 2 seats and 20:00. After confirmation, only the 8:15 PM show matches. |
| “Two seats for Low Tide” | Choose between reviewing the screening search and highlighting the film on the page. |
| “Can you search for some headphones?” | In the [ecommerce playground](https://trywebmcp.com/playground/ecommerce), answer “Under $200.” Its search tool has no brand field. |
| “Can you add the travel organizer to my cart?” | Check that the selected product is `organizer`. When Tiny asks “How many?” say “One.” |
| “Add two backpacks to cart” | Review the product ID and quantity. The playground uses a fictional cart. |

TinyASR transcribes speech on your device. Both editions use local rules for follow-ups. Depending on the field, you can answer with a short phrase, a number, a listed choice, “yes” or “no.” Enter sensitive or unsupported details directly on the site.

#### Hands-free site tools

In Chrome Standard or Kev, open the gear on the bar and turn on **Hands-free site tools** in **Assistant settings**. It starts off for each site. **Enable it only on sites you trust.** Tiny relies on the website’s `readOnlyHint` to identify eligible lookups. A site can label a tool incorrectly, and the tool receives your inputs when it runs.

Choose **Talk to Tiny** to start each English voice command. Leave **Listen for site tool replies** on to answer questions and confirm an action by voice. Tiny only listens during the command and short reply windows.

| Say this | What happens with hands-free enabled |
| --- | --- |
| “I need ticket to Low Tide after 8pm” | [CMC Cinemas](https://cevatkerim.github.io/tiny/) automatically searches for one seat after 8 PM. The 8:15 PM show matches. No ticket is booked. |
| “I’d like to find headphones” | At [Soundroom](https://cevatkerim.github.io/tiny/soundroom/), answer “Apple headphones below $200.” The search runs as soon as the reply supplies both missing details. |
| “Add one Apple Drift to my cart” | Check the product and quantity. At the separate confirmation prompt, say **“Confirm”** to add it to Soundroom’s demo cart or **“Cancel”** to leave the cart unchanged. If Tiny needed a quantity first, that answer alone never confirms the change. |

Only a clear spoken lookup that the site explicitly marks as read-only can run automatically. A conflicting `consequentialHint: true` blocks automatic execution. Supported cart and wish list additions need separate voice confirmation. Typed requests, Kev suggestions, ambiguous matches and other actions, including the cinema visit preview, require **Run tool**. To return to reviewing every call, turn off **Hands-free site tools**.

#### Browser support and privacy

The extension supports Chrome 116 and later. Site tools additionally require the experimental `document.modelContext.getTools()` and `executeTool()` APIs. [Check your browser setup](../examples/cinema/README.md#test-in-chrome). Without these APIs, page search and navigation continue to work.

- Tiny uses top-document tools from the active site. It ignores tools in other frames, duplicate names and definitions outside its size limits. Up to 32 tools are listed. The editor supports up to 12 flat string, number, integer, boolean and enum fields, including Chrome dropdowns that repeat the same string choices with display labels. Nested inputs and other complex schemas are unavailable.
- The site defines its own descriptions, constraints and behavior. Treat tool output as site content. Keep passwords, tokens and sensitive data out of the editor. Only run tools on sites you trust. A tool can send data to a server or change your account.
- Tiny checks active-site access and the tool definition again before invoking it. Closing the panel cancels waiting. An action the site already started may still complete. Check the site before retrying.
- Tool matching needs no new browser permissions. Tiny keeps tool definitions, replies, arguments and results out of provider requests and Debug logs. Text the site displays on its own page can be discovered like other visible content. Unmatched commands follow the normal matching settings.

### Fill in a form

Say or type these in English, or in your [spoken language](#form-commands-in-other-languages). Tiny names the focused field above the bar and adds a faint yellow glow to each field it fills.

| What you say | What happens |
| --- | --- |
| “Text input should be Jack” or “Enter Jack as first name” | Tiny fills the field with that label. “Surname” also finds **Last name**. For other wording, it compares meanings with the bundled MiniLM model. |
| “Next field should be …”, “Next one is New York” | Tiny continues from the focused field. Clicking a field yourself moves the starting point. |
| “From the first dropdown, select two” | “First”, “next”, “previous” and “last” work with field, dropdown, checkbox, date field and other types. |
| “Pick January 31, 2027 from the next date field” | Tiny uses the date format the field asks for. |
| “Let’s fill the form. First name is Kerim. Last name is Ryan. My phone number 456 55 00 and I’m a male” | Tiny fills every part it can place and tells you about the rest. |
| “Focus on Message field. Dictate …” | Everything after **Dictate** is added to the field. |
| “Check …”, “Uncheck …”, “Clear first name” | Change a checkbox or empty a text field. |

After “let’s fill the form”, “focus on” or “dictate”, Tiny waits 2.4 seconds before it ends the turn. Select **Finish now** to end it sooner.

Tiny never fills in or reads a password field, never chooses a file and never submits the form. It can read what other fields already contain to work out what they are for. That happens on your device. The command log shows field names only for recognized form commands. Custom dropdowns without a native field, closed shadow roots and cross-origin frames aren’t supported. Check the values before you submit.

#### Form commands in other languages

Choose the language under **Spoken language**, then say the same things in it: “Vorname ist Jörg”, “Sonraki alan İzmir olsun” or “次の日付フィールドで2027年1月31日を選択して”. English form commands keep working too. Tiny’s own messages stay in English.

- **Supported:** Arabic, Azerbaijani, Bengali, Belarusian, Bosnian, Bulgarian, Cantonese, Chinese, Croatian, Czech, Danish, Dutch, Finnish, French, German, Greek, Hebrew, Hindi, Hungarian, Indonesian, Italian, Japanese, Korean, Macedonian, Malay, Norwegian, Persian, Polish, Portuguese, Romanian, Russian, Serbian, Slovak, Slovenian, Spanish, Swedish, Thai, Turkish, Ukrainian, Urdu and Vietnamese.
- **Not yet:** every other spoken language. For those, type the command in English or switch **Spoken language** to English.
- **Labels:** Tiny matches the words on the page and about 20 common labels, such as first name or city, between your language and English. Matching other labels by meaning works best in English.
- **Auto-detect** uses the language it detected.

The [vocabulary](../engine/form-words.js) has had no review by native speakers. Corrections are welcome.

### Browsing commands

Say or type these commands in the extension. They also work in German, French, Spanish, Italian and Turkish when that is the spoken language. [See the other languages](#browsing-commands-in-other-languages). A page label or model prediction alone cannot trigger them. The embedded widget does not offer these commands.

| Command | What happens |
| --- | --- |
| “Click” or “Click it” | Tiny follows an eligible same-site link or sends a synthetic click to an eligible button, tab or menu item. |
| “Right click” | Tiny sends a `contextmenu` event to the highlighted control. This can open a custom site menu. It cannot open the browser’s native menu. |
| “Scroll down”, “Scroll up”, “Scroll to top” or “Scroll to bottom” | Tiny scrolls the page or a scrollable panel. |
| “Back”, “Go back”, “Forward” or “Go forward” | Request one step in the active tab’s history. At either end the browser can leave the page unchanged. |
| “Reload” or “Refresh the page” | Reload the active tab. Save any edits first. |
| “Zoom in” or “Zoom out” | Move one step on the browser’s zoom scale. |
| “Zoom to 150%” or “Zoom to 150 percent” | Request a specific zoom from 30% to 500%. Tiny reports the browser’s actual zoom. |
| “Reset zoom” or “Zoom back to normal” | Ask for the browser default. Use “Zoom to 100%” to request exactly 100%. |
| “Take a screenshot” | A local extension preview shows the visible part of the active tab. Choose **Save PNG** or **Close**. Nothing saves automatically. |

These commands skip Kev and cloud matching. Speak one command at a time. If Tiny misses a short word, try “Please go back” or “Please zoom in”. If the site has a button named **Back**, use “Highlight Back” to find that button. To try browser navigation, visit two pages on the same enabled site, then try “Go back” and “Go forward”. Leaving the site can end the temporary grant. Tiny does not read the tab’s history or enable itself on other sites.

Chrome uses [per-tab zoom](https://developer.chrome.com/docs/extensions/reference/api/tabs#type-ZoomSettingsScope). Firefox and Safari apply their own zoom preferences, which may affect other tabs on the same site. If a browser or another extension controls zoom, use the browser’s zoom menu.

**Check the highlight before clicking.** Try “Highlight Search” on Meridian, then “Click it” while the gold outline is visible. Each highlight allows one click or right click within 20 seconds. Tiny checks the original element, its label and any destination again. A changed, covered or hidden target needs a new highlight. For plain text, conflicting labels, fields, forms, unverified links or controls that could change data, the bar explains why Tiny stopped. Sites can ignore synthetic events or use them to change data. Use these commands only on sites you trust.

#### Browsing commands in other languages

Choose the language under **Spoken language** first. Everyday phrasings work, including polite questions and text typed without accents. English commands keep working too.

| | Scroll | Find a control, then click it | Open a link |
| --- | --- | --- | --- |
| German | “Scrolle nach unten” | “Klicke auf Messaging”, then “Klick” | “Öffne Messaging” |
| French | “Fais défiler vers le bas” | “Clique sur Messaging”, then “Clique” | “Ouvre Messaging” |
| Spanish | “Desplázate hacia abajo” | “Haz clic en Messaging”, then “Haz clic” | “Abre Messaging” |
| Italian | “Scorri verso il basso” | “Clicca su Messaging”, then “Clicca” | “Apri Messaging” |
| Turkish | “Sayfayı aşağı kaydır” | “Messaging'e tıkla”, then “Tıkla” | “Messaging'i aç” |

As in English, naming a control only highlights it. Say “Klick”, “Tıkla” and so on to click the highlight. TinyASR can misspell a name from another language, such as “Mesai” for **Messaging** in Turkish. If exactly one visible label is close, Tiny highlights it as a **Possible match**. Check it before you click. Recognition of single short words is less reliable, so try “Geh bitte zurück” if “Zurück” is missed. The words are in [browsing-languages.js](../engine/browsing-languages.js). No native speaker has reviewed them yet.

**Screenshots can include private details**, even in areas excluded from search. Tiny uses its existing temporary tab access (`activeTab`). If the browser denies capture, click Tiny’s toolbar icon on that tab and retry. No extra permissions are requested.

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
| **Controls** | [Compare found and skipped controls](#test-a-web-app-toolbar), inspect label sources and highlight a target. |
| **Index** | Inspect searchable titles, manage the saved copy or choose **Turn off & clear**. |
| **Map** | Review visited pages and **Saved controls and headings**. Turn off **Remember controls** to pause updates or choose **Forget map** to erase the site’s entries. |

The Kev edition has a **Use Kev** switch. To try optional paid matching, open **AI matching settings** in Debug. OpenRouter can receive your command and up to 32 short page labels. Audio, the index, saved map and page passages stay local. The provider connection lasts only while Debug is open on the same tab and site. Closing Debug, switching tabs or sites, or choosing **Disconnect** clears the key. [Compare Kev and Jev](../engine/jev-options.md).

## Storage and privacy

- **Saved sites.** A remembered origin and its display, language and site tool settings live in extension-local storage until you turn off remembering or revoke access. Chrome manages the host grant. The list is local to this browser profile.
- **Session.** Restarting Chrome or reloading the extension clears temporary access, temporary display preferences, prefetch permission, maps and session indexes. A map holds up to 20 routes with 32 labels each. Debug keeps the latest 50 commands in memory until cleared or the tab or site changes. Tiny discards audio after recognition.
- **Screenshots.** Tiny keeps the image in the local preview, out of Debug logs and persistent extension storage. It never sends the image to the website, a model or a provider. Delete any PNG you save from your device separately.
- **Search.** Tiny keeps up to six site indexes, each with up to 160 pages. Entries include titles, paths, source flags, content fingerprints and compact numeric embeddings. Tiny discards raw passages after encoding. These records can reveal reading interests.
- **Optional saved copy.** Turn on **Keep index for 7 days** in the popup or **Debug → Index**. Tiny saves this site’s index in the extension’s local IndexedDB. It expires seven days after the last write and is pruned on the next cache access. After a restart, activating the site restores search from an unexpired copy. **Prefetch stays off** until you enable it again. Persistent caching is unavailable in Incognito.
- **Erase data.** Switching off **Keep index for 7 days** deletes the saved copy while keeping session search active. **Turn off & clear** removes both copies. Disabling the bar alone leaves saved data in place. Clear the index and map before changing accounts on a shared device.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The bar did not return | Open the popup on the exact site. Confirm both switches, Chrome’s site access grant and the selected browser profile. In **Manually** mode, tap the gold handle or use the shortcut. |
| A remembered site has an empty index | Check **Keep index for 7 days**. A saved copy can expire or be evicted. Revisit a page or enable prefetch where appropriate. |
| A page is missing | Check **Debug → Page** for the visible label and **Prefetch** for skipped links. Sign-in pages and content rendered only by scripts often need a manual visit. |
| A sentence gets cut off | In **Debug → Commands**, increase the silence delay, then try another turn. |
| The microphone doesn’t start | Visit a normal website, allow the extension microphone prompt, check the system microphone permission and start another turn. Type with the keyboard button to test search separately. |

## Build and test

Run from the repository root with Node 24, npm and Chromium. Packaging also uses `curl`, `zip` and `unzip`.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm test
npm run release:prepare
npm run build:cinema
npm run test:cinema
npm run test:tool-voice
npm run test:languages
npm run test:packs
npm run test:extension-languages
npm run test:extension
npm run test:kev
```

Run `release:prepare` in a Git checkout. It creates `dist/extension/`, `dist/extension-kev/`, `dist/extension-firefox/`, `dist/extension-safari/` and `dist/extension-safari-kev/`. All five ZIPs, the Firefox source archive, [store materials](../docs/store/SUBMISSION.md) and `SHA256SUMS.txt` go to `portable/`. The build verifies pinned model files and license notices and caches them under `portable/kev-cache/`. The [release check](../scripts/check-release.js) tests each package and checks its version, models and notices. Publishing is a separate step.

`npm run build:cinema` builds both [WebMCP demos](../examples/cinema/README.md#test-in-chrome). Serve `dist/cinema/` to try CMC Cinemas at `/` and Soundroom at `/soundroom/`.

The [browser fixture](../tests/extension-fixture.js) simulates Chrome grants and a microphone, runs local models and mocks OpenRouter. Also check the native toolbar, permission prompts, tab changes and site changes in desktop Chrome.

`npm run test:packs` downloads every language pack (about 1.3 GB) and short [FLEURS](https://huggingface.co/datasets/google/fleurs) recordings to `portable/language-packs/`, then transcribes them with the packaged recognizer. Name a pack to check only that one, such as `npm run test:packs en-es-it-pt`. That pack is enough for `npm run test:extension-languages`, which covers consent, a damaged download, a Spanish voice command, reuse and removal.

Run `npm run test:actions` for the browsing command checks [in English](../tests/extension-actions.js) and [other languages](../tests/extension-commands.js). With `CHROME_BIN` pointing to a full Chromium build supporting `Extensions.triggerAction`, `npm run test:native-actions` loads the extension in a disposable profile. The test checks the actual toolbar grant, keyboard input, in-app history, reload, per-tab zoom, click and menu events, scrolling, screenshot pixels and PNG download on a synthetic page. Only the test browser enables extension debugging.

Use `EXTENSION_DIR=dist/extension-kev npm run test:native-actions` for the Kev edition. This also runs “I want to look up keywords” on a local copy of Meridian and checks that Search opens only after “Click it”.

### Test Firefox and Safari builds

After installing the dependencies above, run these commands to create the three archives in `portable/` and test their contents.

```sh
npm run package:firefox
npm run package:safari
npm run package:safari-kev
npx playwright-core install firefox webkit
npm run test:portable-extension
npm run test:actions -- firefox
npm run test:safari-kev
```

The [portable extension tests](../tests/portable-extension.js) run packaged scripts and workers in Playwright’s Firefox and WebKit engines. They simulate WebExtension APIs and feed recorded audio to the AudioWorklet. Firefox needs a working audio backend. Also test the native browser toolbar, permission prompts, extension windows and microphone using the temporary installation steps above. WebKit on Linux does not validate the macOS Safari extension host.

### Check a release in desktop Chrome

Use a fresh profile or a test profile without sensitive data. This run exercises the parts the automated fixture simulates.

1. Load a single edition. On [Meridian](https://tiny-guide-reading-room.k-324.workers.dev/), enable Tiny and decline the optional host request. The bar should work in the current tab. A new tab on Meridian should have no bar.
2. In the first tab, check **Remember this site**, allow access and choose **Always**. Enable search and seven-day storage. Open **Two spacewalks to keep a station cool** from the homepage and check the index. Leave prefetch off.
3. Restart Chrome. Open [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help) without clicking the toolbar. The bar should already be visible. Ask “Find the story about torn gloves.” Check the result and confirm that **Prefetch linked pages** is off.
4. Choose **Talk to Tiny**. Allow the extension to use the microphone, return to Meridian and try “Highlight Search” on the news page. Check that the microphone stops after the turn. Start a second turn and switch tabs to check cancellation.
5. Turn off **Enable on this site** and reload. The bar should be gone. Repeat the test using Chrome’s site access controls to revoke the grant. Confirm automatic access ends in both cases.
