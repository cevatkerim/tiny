# Tiny Assistant privacy policy

Last updated January 2, 2027

Tiny Assistant helps you find controls and content on websites by speaking or typing. This policy covers the Chrome, Firefox and Safari extensions. The last sections describe the separate project website, embedded demos and recorder.

**Speech recognition runs on your device.** The extensions work without an account or API key. They have no analytics or advertising service. Their developers do not receive your recordings, commands, browsing history or search index through the extensions.

## Differences between browsers

- **Chrome.** Standard and Kev include local speech and search. Kev adds on-device control matching and site tool suggestions. Both offer optional OpenRouter text matching. Chrome may open a setup tab that briefly checks the microphone. If you allow the extension in Incognito, site activation there is temporary and the persistent search cache is unavailable.
- **Firefox.** Speech, search and matching run locally. This build has no OpenRouter connection or API key field. Voice input and Debug use separate extension windows. Private browsing is disabled.
- **Safari.** Speech, search and default matching run locally. The experimental Kev edition bundles an additional on-device model and saves the **Use Kev** switch for the browser session. Optional OpenRouter text matching is available. Voice input and Debug use separate extension windows. Private browsing is disabled.

All editions can request linked pages if you turn on prefetch. The following sections apply to all three browsers unless stated otherwise.

## What the extensions read

**Site access.** Opening the toolbar popup gives Tiny temporary access to identify the active tab and show its site. Once you enable Tiny, it checks the tab, window, page address and document to show the bar on the right page. It reads visible headings, headlines, links and control labels to suggest and highlight matches and follow eligible links. It looks for common sensitive fields and private regions to exclude. These filters can miss personal information in page text.

**Remember this site** starts checked. If you enable Tiny with this option and approve the browser’s site permission, the bar can return automatically. A browser grant can cover the specified scheme and host across ports. Tiny also checks the exact origin, including the port. Uncheck the option before enabling to use Tiny in this tab only.

**Voice and keyboard.** You start each voice command and the browser controls microphone access. On Firefox and Safari, select **Start speaking** in the voice window. Tiny processes audio in memory, stops capture at the end of a turn or on cancellation and saves no recording. It uses the transcript or your typed text to match the request. The bar responds to pointer movement, clicks and keyboard shortcuts. A website may observe keystrokes on its page. Avoid entering secrets or using Tiny on sensitive pages.

**Voice follow-ups in Chrome Standard and Kev.** **Listen for site tool replies** is on by default for each site. After a clear English voice request, Tiny can reopen the microphone once for missing tool inputs and, if you enable hands-free mode, separately to confirm an action such as adding an item to a cart. Each reply uses your existing microphone permission. Tiny displays the question and speaks a built-in prompt if a local English voice is available. Unfamiliar field names stay on screen. Tiny gives you about three seconds to start speaking and stops after a pause or eight seconds in total per reply. Tiny processes replies on your device and keeps them out of Debug and provider requests. Choose **Cancel** to stop listening or turn off the setting for that site. Typed requests and manual tool selection leave the microphone off. You start each new voice command.

**Browsing commands.** You can say or type a command to go back or forward, reload the tab, zoom, scroll or click or right-click a recent highlight. Tiny checks the active document before acting. It asks the browser to navigate without reading history entries. The browser may remember zoom levels for a site. A page label or model prediction alone cannot issue these commands. Navigation can make normal browser requests. Sites can observe changes to the view and respond to clicks or custom menu requests, including by making network requests or changing your data.

**Filling in forms.** When you give a command that could be for a form, Tiny reads the labels, types, choices and existing contents of the form fields on the page. It uses them on your device to find the right field and keeps them in memory only for that command. It never reads or fills in password fields and never submits a form. Your words go into the fields you name, where the website can read them. Tiny does not send recognized form commands or field contents to OpenRouter. Debug shows the names of the fields and hides the values. If Tiny does not recognize a command as one for a form, it handles and logs the text like any other command.

**Screenshots.** “Take a screenshot” uses temporary tab access to capture the visible part of the active tab. The image may include sensitive information, even in areas excluded from page search. Tiny opens a local extension preview and never sends the image to the website, a model or a provider. The image stays out of Debug logs and persistent extension storage. Choose **Close** to discard it or **Save PNG** to save a file. Tiny never saves it automatically. Delete any saved file separately on your device.

## Local records and deletion

Tiny uses the browser profile’s extension storage. Anyone with access to that profile may learn about your interests from page titles, paths, commands or search records. Clear them before sharing a profile or changing site accounts.

- **Access and display settings.** Remembered origins and bar settings stay in local extension storage until you turn off remembering, disable that site or revoke browser access. Temporary permissions, silence delay, temporary settings and window associations use session storage. You can also revoke microphone access in your browser or operating system.
- **Control map.** By default, Tiny keeps eligible page routes, labels, titles and visit times for the session so it can locate a control you saw earlier. A site map holds up to 20 routes with up to 32 labels each. In **Debug → Map**, turn off **Remember controls** to pause updates and select **Forget map** to erase the entries.
- **Commands.** Debug can display the latest 50 commands in memory, including transcripts, results, timestamps, timing and, if enabled, provider request text, choices and reported usage. Use **Debug → Commands → Clear** or switch tabs or sites to reset this log. Closing Debug alone can leave the log available in the active tab.
- **Search by meaning** is optional. Tiny reads eligible titles, previews and text passages on pages you visit. It converts passages to numeric search vectors on your device. The index contains titles, paths, fingerprints, source information and vectors. It discards the raw passages after encoding. Tiny keeps up to six site indexes with up to 160 pages each.
- **Keep index for 7 days** saves a copy of that site’s index in the extension’s IndexedDB. A copy expires seven days after its last write. Tiny prunes expired copies on its next access to the cache. This option is unavailable in Incognito. Turn it off to erase the saved copy while keeping session search active.

Extension session records last for the browser session. To delete both copies of a site index, use **Debug → Index → Turn off & clear**. Disabling a site can leave the map and index in storage. Clear these before disabling if you want to erase them too.

## When information leaves your device

**Websites you use.** Opening links makes normal browser requests. Separately, **Prefetch linked pages** lets Tiny read eligible direct links on the current site for search, in batches of up to 20. This starts off. The site receives the requested path and ordinary connection information such as your IP address. Tiny requests same-origin HTML without credentials, cookies, referrers or redirects. It checks for likely actions, but a server can change data even on a read request. Only use prefetch on trusted sites.

**WebMCP site tools.** On sites you enable, Tiny can read tool names, descriptions, annotations and input schemas from the active document when the browser supports WebMCP. By default, you select **Run tool** to give the displayed arguments to that website’s tool. The site can make network requests, change data or retain the information under its own policies. Tiny displays the response as text. It keeps tool definitions, arguments and responses out of Debug logs and OpenRouter requests. Results the site itself puts on the page are ordinary page content and may appear in page search. Closing a tool cannot undo work the site has already performed.

**Kev tool suggestions.** With **Use Kev** on, the Kev edition can compare an unresolved English request with tool names, short descriptions and field definitions on your device. It can suggest field values drawn from your request. This uses existing site access and requires no new permissions. You must select **Run tool** to act on a suggestion, even in hands-free mode.

**Hands-free site tools** is off by default for each site in Chrome Standard and Kev. Enable it only on sites you trust. A clear English voice request can send inputs to a lookup tool automatically, including details you provide in a spoken reply. The site must mark the tool as read-only, but its label can be wrong. To add an item to a supported cart or wish list by voice, you must give a separate **“Confirm”** reply. Say **“Cancel”** to decline. Typed requests, ambiguous matches, visit previews and other actions still require manual review.

**Language downloads.** English, Russian and Ukrainian speech is built in. If you choose another spoken language, Tiny asks before downloading its model from [Hugging Face](https://huggingface.co/privacy). Hugging Face and its content network receive ordinary connection information such as your IP address, and the file requested shows which group of languages you chose. Tiny sends no recordings, commands, page information, cookies or referrer with it. The file stays in the extension’s storage until you choose **Delete downloaded languages** in the toolbar popup, or the browser removes it.

Turning prefetch off stops pending reads and removes entries collected only by prefetch. Prefetch stays off after a restart. Previously saved results can still be present in a saved index.

**Optional cloud matching on Chrome and Safari.** If you enter a personal OpenRouter key in **Debug → AI matching** and enable it, Tiny sends the key directly to OpenRouter over HTTPS to verify and authenticate requests. Each matching request can send your typed or transcribed command and up to 32 short visible labels. These can contain personal details. OpenRouter can route the text to a model provider. A fallback model may receive a second request. Provider charges may apply.

Tiny does not send audio, full page HTML, form field contents, the control map or the search index to OpenRouter. The extension keeps the key in memory. Disconnect, close the Debug panel or change tabs or sites to clear it. To revoke a key, use your OpenRouter account. OpenRouter and its providers may receive connection metadata and retain requests under their own policies and your account settings. Deleting local records does not delete information they received. See [OpenRouter’s privacy policy](https://openrouter.ai/privacy) and [provider data practices](https://openrouter.ai/docs/guides/privacy/data-collection).

The extensions use this information only for the features described above. Tiny does not sell extension user data or use it for advertising, credit decisions or training models.

## Project website and embedded demos

Visiting a hosted page or downloading a release sends ordinary web request information, such as your IP address, requested URL, browser information and time, to the host. The project website uses [Cloudflare](https://www.cloudflare.com/privacypolicy/) and the repository and releases use [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Their policies and the host’s configuration govern request logs. You do not need to visit these sites to use the installed extension.

On Meridian, the widget runs as part of the web page. The host site can access its own widget, including commands and page data. The demo widget keeps recent commands, responses and highlight state in the site’s tab storage, up to 16 messages. It checks for expiration 30 minutes after the last save when reading that state. Settings such as the silence delay and selected models can last for the tab. Clear site data in your browser to remove local records.

Speech, MiniLM and Kev are optional on Meridian. You can type without downloading any of them. Choosing **Download & talk** downloads missing speech files from GitHub Pages and starts microphone setup. Choosing **Download** for MiniLM or Kev requests the missing files from [Hugging Face](https://huggingface.co/privacy) and [jsDelivr](https://www.jsdelivr.com/terms/privacy-policy). These hosts receive the requested file URLs and connection metadata. The widget verifies the files and may keep them in browser cache storage. Use **On-device models → Clear model downloads** to erase the saved speech and model files. Browser extensions bundle their models instead.

CMC Cinemas and Soundroom are fictional WebMCP demos hosted on GitHub Pages. They share the same origin and Tiny site settings. Each page displays the latest tool inputs and results in memory until reload. CMC keeps a temporary visit plan and Soundroom keeps a temporary cart. Neither demo makes reservations or takes payments.

The hosted Meridian demo matches locally. Sites that embed their own copies may configure different servers, actions, retention or optional OpenRouter matching. Check the host site’s privacy policy.

## Separate TinyASR Live recorder

The recorder processes audio locally. Transcript history stays in the tab’s memory until cleared or reloaded. You control any text you copy or files you export. If you enable assistant replies, finalized transcript text, conversation context and relevant tool inputs and results can go to OpenRouter or configured providers such as OpenAI and Mistral. Realtime modes use the server running the recorder’s bridge, which also handles any personal OpenRouter key for that connection. Use a server you trust. Disable the assistant or reload to clear the browser’s in-memory key.

## Questions and changes

Contact the maintainers through the [Tiny Assistant project](https://github.com/cevatkerim/tiny/issues). Issues are public. Keep keys, private URLs, recordings and personal information out of public reports. Updates to this policy will appear here with a revised date.
