# Reviewer instructions · Tiny Assistant 0.10.0

## Short version for the dashboard

Use desktop Chrome 116 or later. No sign-in, API key, paid service or microphone is needed for the typing tests. Visit https://tiny-guide-reading-room.k-324.workers.dev/ and open Tiny Assistant from the toolbar. Uncheck Remember this site, then turn on Enable on this site. Use the keyboard icon in the bottom bar to enter “Show me something about spacewalks.” The first headline is highlighted. Choose Open article to read it.

After visiting two pages in this tab, try “Go back”, “Go forward” and “Reload”. Try “Zoom in” and “Reset zoom”. Return to the homepage. Type “Scroll down” and “Scroll to top.” Enter “Highlight Search” and verify that the menu stays closed. Within 20 seconds, enter “Click it” to open the topic menu. Enter “Take a screenshot” and choose Close in the local preview. No image should save automatically. If capture is denied, click Tiny’s toolbar icon in the same tab and retry.

In the same tab, visit https://tiny-guide-reading-room.k-324.workers.dev/help. In the popup, enable Search by meaning, then Prefetch linked pages. Open the debug panel and wait for Prefetch to show 9 ready. Ask “How do I recover a deleted file?” Tiny highlights Version history. No guide opens until you choose Open page.

Voice is optional. Leave Spoken language on English for this example. Select Talk to Tiny and allow microphone access when prompted. If an extension setup tab appears, allow access there, return to the sample site and select Talk to Tiny again. Say “Highlight Version history” and pause. Press Alt+Shift+S if the bar is hidden. To test Auto-detect, select it in the popup, choose English under If unsure, use, then speak another command. Expand the latest entry in Debug → Commands to see which language was used.

## Additional checks

These are ordinary sample pages without a built-in assistant. The separate project homepage includes an embedded widget, so use the URLs above to isolate the extension.

1. **Check a skipped link.** With prefetch on, visit [the link examples](https://tiny-guide-reading-room.k-324.workers.dev/checks). In **Debug → Prefetch → Actions**, expand **Take my money**. The panel identifies MiniLM and shows the similarity threshold. Explicit labels such as **Add to cart** show a rules decision. These examples cannot make purchases.
2. **Check persistence.** Return to the [news page](https://tiny-guide-reading-room.k-324.workers.dev/). Turn off prefetch. Check **Remember this site**, grant access to this host, and turn on **Keep index for 7 days**. Open the spacewalk story and check **Debug → Index** for the article text entry. Restart Chrome. Visit [Studio Help](https://tiny-guide-reading-room.k-324.workers.dev/help) and ask “Find the story about torn gloves.” Tiny can retrieve the spacewalk story from the saved index. Prefetch stays off.
3. **Check the optional integration.** Open **Debug → AI matching** to inspect the data disclosure and available providers. The bundled search and voice tests work with this disconnected. Live matching requires an OpenRouter key and may incur charges. Never enter private credentials in public feedback.
4. **Clean up.** With the site enabled, choose **Debug → Commands → Clear**, **Index → Turn off & clear** and **Map → Forget map**. Turn off **Enable on this site** in the toolbar popup. Revoke the microphone grant in Chrome if used.

## Optional WebMCP check

Use a profile with the experimental WebMCP discovery and execution APIs. Enable Tiny on [CMC Cinemas](https://cevatkerim.github.io/tiny/). Check that the wrench lists three tools and that typing “Two seats after 8 PM” only shows the arguments until you select **Run tool**. With the cinema’s **Site tools** switch off, ordinary page search remains available. Turn it back on for the voice checks.

On [Soundroom](https://cevatkerim.github.io/tiny/soundroom/), select **Talk to Tiny** and say “I’d like to find headphones” in English. When **Listening** appears, answer “Apple headphones below $200.” The microphone should reopen only once. **Last request** should remain unchanged until you select **Run tool**. Turn off **Listen for site tool replies** in Tiny’s settings for this site and repeat. The question should remain available for typing with no automatic microphone capture.

Restore **Listen for site tool replies** and turn on **Hands-free site tools** in **Assistant settings**. The second switch starts off. Both demos share this setting.

1. Select **Reset** on Soundroom and repeat the spoken search and reply. Only Apple Drift should remain, without pressing **Run tool**.
2. Say “Add one Apple Drift to my cart.” Wait for a separate confirmation prompt. Say “Cancel” and verify the cart is empty. Repeat and say “Confirm” to add exactly one item. Typing the same request should still require **Run tool**.
3. On CMC, say “I need ticket to Low Tide after 8pm.” The 8:15 PM showing should appear automatically. **My plan** should remain empty.
4. Say “Plan Low Tide at 8:15 for two.” The preview should open only after you select **Run tool**. Cancel the preview and turn off **Hands-free site tools**.

## Package notes

The service worker handles grants and tab changes. The extension runs voice recognition and search in a bundled offscreen document with dedicated workers, even when Debug is closed. The ZIP includes the JavaScript, WebAssembly, TinyASR speech files, TinyLID language detector, Silero voice detector, MiniLM weights and license notices. The optional OpenRouter integration returns data for choosing a visible label. The extension runs no code from that response. If a user picks a language that isn’t built in and agrees, the extension downloads its model weights from Hugging Face, checks a pinned digest and passes them to the packaged runtime as data. The separate website’s model picker belongs to the web demo.
