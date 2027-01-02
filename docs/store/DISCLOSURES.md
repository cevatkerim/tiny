# Chrome Web Store privacy fields · Standard 0.10.0

These are draft responses for the publisher. Review the current dashboard wording, the final ZIP, provider terms and actual operational practices before certifying. The store item is the Chrome extension. The separately hosted widget and recorder have different network behavior.

## Single purpose

Help people browse websites they enable by voice or keyboard. They can find and activate eligible controls, go back or forward, reload, zoom, scroll, review a local screenshot of the current view, fill in form fields they name and search eligible pages indexed from the site. On sites that provide WebMCP tools, people can review inputs and run a tool or opt in to hands-free lookups and voice-confirmed actions such as adding an item to a cart.

## Why each permission is needed

| Manifest entry | Justification for the dashboard |
| --- | --- |
| `activeTab` | On a toolbar click, identify the active site and allow the user to enable Tiny in just this tab. Use the temporary grant to capture the visible tab for a local preview only on an explicit screenshot command. |
| `scripting` | Inject the packaged bar and page reader in the active, enabled document. Discover same-document WebMCP tools and run them on confirmation or, with per-site opt-in, automatically for eligible spoken lookups. Read eligible labels, highlight a result, follow an eligible link or extract text for search when enabled. On explicit commands, read form fields and fill in the ones the user names, scroll or send a click or context menu event to a revalidated highlight. |
| `sidePanel` | Let the user inspect matches, commands, indexed pages and skipped links, manage the map and index, adjust the speech delay and choose optional AI matching while viewing the page. |
| `storage` | Keep temporary access, maps, search indexes and settings in extension session storage. Store the exact origins and display choices users ask Tiny to remember in extension-local storage. The optional seven-day index uses local IndexedDB. |
| `offscreen` | Run microphone capture for a voice command and optional site tool replies, plus the bundled speech and search workers, while the popup and Debug panel are closed. Tiny uses the USER_MEDIA and WORKERS reasons. It stops capture when the turn ends or the active tab changes. |
| Optional `https://*/*` and `http://*/*` | Users may choose sites on either scheme. When they enable a remembered site, Tiny requests only the current scheme and hostname. It checks the exact origin, including port, before restoring the bar. Chrome’s activeTab grant provides the temporary alternative. No installation-time access to all sites is requested. |

**Microphone.** Chrome prompts separately through getUserMedia when the user requests voice input. The setup tab stops its test stream immediately. **Listen for site tool replies** starts on and can be disabled per site. After a clear English voice request, Tiny can reopen the microphone once for missing inputs and, with hands-free mode enabled, separately to confirm an action. Each reply uses existing permission for up to eight seconds. Tiny speaks only built-in prompts using a local English voice when available. Typed requests and manual tool selection leave the microphone off. There is no manifest permission for browsing history, tabs, downloads or broad required host access.

**Remote code.** Suggested answer **No**. All executable code, workers, WebAssembly runtimes, speech files and MiniLM weights are packaged in the Standard ZIP. The CSP allows the local WASM runtime. Optional speech language packs are model weights that Tiny downloads from Hugging Face only after the user chooses **Download**. They are verified against pinned SHA-256 digests and read as data by the packaged runtime. Optional linked-page reads parse HTML as data. Optional OpenRouter requests return a constrained choice token or no match. None of these sources supplies executable code, selectors or navigation instructions. The separately hosted Meridian demo has its own downloads.

## User data categories

Disclose local handling as well as optional transfers. Use the dashboard definitions in effect at submission. The [Chrome Web Store user data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) explicitly includes purely local processing.

| Category | Suggested response and scope |
| --- | --- |
| Website content | **Yes.** Contents of form fields, read on the device for a form command. Visible labels, titles, links, eligible passages, local search vectors and user-requested screenshots. A screenshot can include private details excluded from search. Optional OpenRouter requests can include up to 32 short visible labels. |
| Web history | **Yes.** Enabled site origins, selected URLs and paths, visited-page titles and timestamps for navigation and search. Tiny has no access to the browser’s full history database. |
| User activity | **Yes.** Commands, interactions that reveal or control the bar, tab changes and local diagnostic events. Audio is processed on-device. There is no behavioral analytics service. |
| Authentication information | **Yes.** Users can provide an OpenRouter key. Tiny sends it to OpenRouter for verification and matching, keeps it in memory while connected and excludes it from logs and persistent storage. |
| Personal communications | **Disclose conservatively.** Typed and transcribed messages can be sent for optional matching. Tiny does not request mailbox or messaging account access. |
| Personally identifiable information | **Disclose conservatively.** Commands, voice or website labels may identify individuals. Tiny does not require user registration. Do not promise that filtering removes every personal detail. |
| Location | **Review the IP address definition.** Tiny does not request geolocation or infer location. Visited sites, optional OpenRouter and Hugging Face for optional language packs receive the connecting IP through ordinary requests. If the dashboard includes this in location, disclose it. |
| Health information | No dedicated health data feature. Assess whether incidental health content in commands, article titles or passages meets the dashboard definition before answering. |
| Financial and payment information | No checkout, card collection or bank integration. A user can dictate a payment detail into a form field on a website. Tiny handles it on the device and does not store it. Debug can display provider token usage and reported request costs. Check the current definition against those costs and incidental website text. |

If the form separately lists audio, disclose voice commands in the user’s chosen language, English site tool replies, optional local language identification and temporary on-device microphone processing. A score or vector derived from user data remains subject to the same use restrictions as its source.

**Screenshot handling.** The image stays in the extension preview unless the user chooses **Save PNG**. Tiny excludes images from logs and persistent extension storage and never sends them to the website, a model or a provider.

## Optional transfers

- **Site interactions.** Sites can respond to scrolling, clicks and custom menu requests with network activity or changes to account data.
- **Site tools.** By default, choosing **Run tool** sends the reviewed arguments to the website’s WebMCP tool. **Hands-free site tools** starts off per site. If enabled, clear spoken lookups can send arguments automatically when the site supplies `readOnlyHint: true` without a conflicting consequential hint. The hint can be inaccurate. Supported cart and wish list additions require a separate voice confirmation. Other actions require **Run tool**. The site can transmit arguments to a server. Tiny excludes tool definitions, follow-up replies, arguments and results from provider requests and Debug logs.
- **Prefetch.** The current website receives requests for direct same-origin HTML. No cookies, credentials, referrer or redirect following. Server logs can contain IP addresses and requested paths. The user chooses this separately from search.
- **Language packs.** If the user picks a language that isn’t built in and agrees to the download, Hugging Face and its content network receive an ordinary file request. It reveals the IP address and the language group. No audio, page data, cookies or referrer are sent.
- **AI matching.** The extension checks a personal key at `https://openrouter.ai/api/v1/key`. Matching uses `/api/v1/decisions` or `/api/v1/chat/completions`. The user’s request text and short visible labels can reach OpenRouter and its selected inference provider. Combined mode may try Mistral after Jev. Raw audio and the site index stay local.

## Publisher decisions

Use [the published privacy policy](https://tiny-assistant-meridian.k-324.workers.dev/privacy) in the Privacy practices tab after checking it in a signed-out browser. The [source policy](PRIVACY.md) also explains the website.

Before submitting, verify that provider routing, logging, training settings and human access comply with [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use). Confirm data is used only for the stated purpose, restricted transfers are respected, and user data is never sold, used for advertising or used for credit decisions. Only an authorized publisher should accept the dashboard certifications.

Chrome calls for an affirmative Limited Use statement on the extension’s website. After confirming the practices above, publish this statement on the linked policy or another clearly linked page if it is not already present.

> Tiny Assistant’s use of information received from Google APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

See [privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [privacy policy requirements](https://developer.chrome.com/docs/webstore/program-policies/privacy) and [remote hosted code guidance](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code).
