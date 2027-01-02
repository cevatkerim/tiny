# Tiny Assistant for Safari · macOS · 0.10.0

## Product page fields

| Field | Draft |
| --- | --- |
| App name | Tiny Assistant |
| Subtitle | Find pages and controls |
| Category | Productivity |
| Language | English |
| Keywords | voice,search,headlines,navigation,dictation,local,semantic,website,help |
| Promotional text | Remember a detail from a story? Describe it out loud or type a few words to find a match on sites you enable in Safari. |
| Privacy policy URL | https://tiny-assistant-meridian.k-324.workers.dev/privacy |
| Marketing URL | https://tiny-assistant-meridian.k-324.workers.dev/ |
| Suggested support URL | https://github.com/cevatkerim/tiny/issues |

## App description

Use your voice or keyboard to find a control, story or help page in Safari. Tiny Assistant puts a small bar on websites you choose and highlights matching items. Say the words on the page, review the result and choose whether to follow a link.

Try “Show me something about spacewalks” on a news page. Choose Open article to read the story. On a site you enable, Tiny keeps a temporary map of eligible page paths and visible labels to help you return to a control.

Try “Go back”, “Go forward”, “Reload”, “Zoom in”, “Reset zoom” or “Scroll down” in English, or the same commands in German, French, Spanish, Italian or Turkish. After reviewing a highlight, say or type “Click it” within 20 seconds to activate an eligible target once. “Right click” requests the site’s own menu. Sites can ignore clicks or respond by changing data.

Where tab capture is available, “Take a screenshot” opens a local preview of the visible tab. Check for private details before choosing Save PNG or Close. Tiny never uploads or automatically saves the image.

Turn on Search by meaning to find details inside pages as you browse. Keep the index for seven days if you want to search again after a restart. Debug lets you review and erase the saved copy.

On trusted sites, you can separately enable Prefetch linked pages to search eligible pages before opening them. These requests go to the same site without cookies. Sites see the requests and checks can miss action links.

Choose Talk to Tiny and then Start speaking in the voice window. Choose from 73 languages under Spoken language. English, Russian and Ukrainian are built in, with optional Auto-detect between them. Others download once from Hugging Face after you agree. For short commands, a fixed language works best. Semantic search works best in English. Tiny does not translate. Speech recognition and search run on your Mac without an account or API key. A keyboard option works without a microphone. Avoid typing secrets because websites may observe keystrokes.

Optional AI matching uses your own OpenRouter key. When connected, OpenRouter may receive your command text and up to 32 short visible labels per request. Provider charges may apply. Audio stays on your device.

Enable the extension in Safari settings and turn it on for a website you trust. Uncheck Remember this site first to use it in one tab. Voice and Debug use separate extension windows. Private browsing is unavailable.

## Package and review through the web

Use `Tiny-Assistant-Safari.zip` from the release. [Enroll in the Apple Developer Program](https://developer.apple.com/programs/enroll/) and follow [Apple’s Safari Web Extension Packager instructions](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect). The web flow supports packaging from a browser. Native Safari testing is still needed before release.

1. With an enrolled developer account and the appropriate team role, go to **App Store Connect → Apps → + → New App**. Create a **macOS** app record or use the existing record. Confirm the app name, primary language, bundle ID and SKU with the owner. The current target is desktop Safari. This kit makes no iOS or iPadOS compatibility claim.
2. Go to **Users and Access → Xcode Cloud → Safari Web Extension Packager → Upload**. Supply the complete Safari extension, including the root manifest, workers, models, icons and licenses. Check packaging status under Xcode Cloud. The extension package is input for Apple’s packager.
3. Distribute the packaged build through **TestFlight**. Review reported exceptions and run the checks below on macOS. Confirm microphone access, extension windows, site permission prompts, icon appearance, minimum supported OS and native container behavior. Fix issues and retest before review.
4. Capture the actual macOS build in use. Apple lists 1280 × 800, 1440 × 900, 2560 × 1600 and 2880 × 1800 screenshots for Mac. Use [the current specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). The Chrome captures and promo tile are reference material only.
5. Complete App Privacy, age rating, rights, export compliance, support and contact details, availability, pricing and release choices with the owner. In **Apps**, select the correct app and tested build, add it for review and submit when the publisher approves.

## App Privacy and permissions

Apple defines collection in terms of off-device transmission that allows access beyond servicing a real-time request. Assess the **final packaged app and its partners**, including any container code or SDKs. See [App privacy details](https://developer.apple.com/app-store/app-privacy-details/).

- Speech audio is processed on-device. Search vectors, site preferences, the visit map and debug history stay local. The extension has no advertising identifier, tracking SDK, analytics endpoint or cross-app advertising feature. The manifest disables private browsing.
- The toolbar requests access to the active tab. The packaged script discovers visible labels, highlights a result and reads eligible passages for local search when enabled. Optional site access supports returning to a chosen host. Storage supports site settings, search and navigation. Voice uses a visible window and the browser’s microphone permission. Suggested usage description if requested by the packager or native container is “Use the microphone to recognize a voice command on this Mac after you select Start speaking.”
- Explicit commands can scroll or send a click or context menu event to a revalidated highlight. Verify visible-tab capture with temporary access on macOS. The local preview can include sensitive content. Tiny keeps images out of logs, persistent extension storage and provider requests.
- Prefetch is off initially. Enabling it sends direct page requests to the active website. Sites receive requested paths and ordinary connection information. The extension omits cookies and credentials and blocks redirects.
- **Review cloud matching before choosing Data Not Collected.** The app can send a personal API key, request text and short page labels to OpenRouter over HTTPS. A selected inference provider may process text. Determine applicable retention and access from the final integration, contracts and settings. Optional use does not automatically qualify for Apple’s optional disclosure exception.
- If retained by the publisher or a partner, evaluate **Other User Content** for commands, **Browsing History** for visible page labels, **Search History** for queries and **Identifiers** or **Other Data** for account and request metadata under Apple’s definitions. Review any IP logs. The feature’s purpose is **App Functionality**. Assess linkage to a user, including the provider account associated with a key. Confirm tracking answers and any privacy manifest requirements from the final binary. Avoid certifying another party’s practices without evidence.

## App Review notes

No sign-in or paid account is needed to test local features. In a regular Safari window, enable Tiny Assistant in Safari settings and visit https://tiny-guide-reading-room.k-324.workers.dev/. Open the extension and turn on **Enable on this site**. Grant access if prompted.

Type “Find dental insurance” in the bottom bar. The dental story should be highlighted. Select **Talk to Tiny**, confirm the original host in the new window, press **Start speaking** and grant microphone access. Say “Highlight Search” and pause or select **Finish**. The voice window returns the command to the original page.

While Search is highlighted, type “Click it” within 20 seconds. Test “Scroll down” and “Scroll to top.” Try “Take a screenshot” and choose **Close** if a preview opens. If access is denied, click Tiny’s toolbar icon in the same tab and retry.

Visit https://tiny-guide-reading-room.k-324.workers.dev/help in the same tab. Enable **Search by meaning** and **Prefetch linked pages**. Open Debug in its own window and wait for nine ready. Ask “How do I recover a deleted file?” Tiny should highlight **Version history**. Choose **Open page** to follow the link.

In Debug, inspect the optional AI settings with no key entered. Local testing can proceed with the integration disconnected. Disable prefetch, clear the index and map, then turn off site access. Provide a monitored App Review contact and any requested private test credentials through Apple’s review fields only.
