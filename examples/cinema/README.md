# CMC Cinemas · WebMCP extension demo

Three films start after 8 PM. Which ones have room for two? The showtime buttons tell you when the films start. CMC also knows how many seats are left and exposes that information through WebMCP.

[Open CMC Cinemas](https://cevatkerim.github.io/tiny/) or try the [Soundroom headphone catalog](https://cevatkerim.github.io/tiny/soundroom/). Both fictional sites use the [Tiny Assistant 0.10.0 extension](https://github.com/cevatkerim/tiny/releases/tag/v0.10.0) in a compatible desktop Chromium browser. Neither has an embedded assistant.

## Test in Chrome

1. [Install Tiny for Chrome](../../extension/README.md#install-one-chrome-edition) (Standard or Kev) or [update your existing installation](../../extension/README.md#update-an-existing-installation).
2. Use a test profile with the [experimental WebMCP API](https://developer.chrome.com/docs/ai/webmcp/imperative-api). In builds offering `chrome://flags/#enable-webmcp-testing`, enable the flag and relaunch. Tests here use Chromium 156 with `--enable-features=WebMCPTesting`. A regular Chrome installation may lack this API.
3. Use the [hosted demo](https://cevatkerim.github.io/tiny/) or serve your own copy. From the repository root with Node.js 24 and Python 3, run

   ```sh
   npm run build:cinema
   python3 -m http.server 4175 --bind 127.0.0.1 --directory dist/cinema
   ```

4. Open the hosted demo or [your local copy](http://127.0.0.1:4175/) and look for **3 tools registered**. Use HTTP on loopback or HTTPS. Opening the HTML file directly does not provide a test origin.
5. Click Tiny’s toolbar icon and enable **Enable on this site**. For a temporary test, uncheck **Remember this site** first. Close the popup. Use **Alt+Shift+S** (Option+Shift+S on Mac) to reveal Tiny.
6. Select the wrench or type **Site tools** to see what the page offers. You can also copy a sample into Tiny’s keyboard input or say it in English. Review the site, tool name and fields before pressing **Run tool**. No API key is needed.

| Try this | Expected result |
| --- | --- |
| Two seats after 8 PM | `find_screenings` gets `{"seats":2,"after":"20:00"}`. Low Tide and Night Train qualify. Afterglow at 8:30 PM has one seat left. |
| What is Afterglow about? | `film_details` returns the synopsis, runtime and director. |
| Plan Low Tide at 8:15 for two | `prepare_visit` opens a $24 review. Change the group size, cancel or save to the page’s temporary plan. |

Choose **Inspect last call** on the page to compare the inputs, result and schemas. Switch **Site tools** off to unregister all three tools. Try “Find Night Train at 9:30 PM” to highlight the visible showtime. Switch them back on and the wrench returns.

**Try a follow-up.** Open [Soundroom](https://cevatkerim.github.io/tiny/soundroom/) or [your local copy](http://127.0.0.1:4175/soundroom/). Say or type “I’d like to find headphones.” Answer “Apple headphones below $200.” Check the fields, choose **Run tool** and look for Apple Drift at $179.

**WebMCP unavailable** means the browser cannot register tools on this page. The cinema still works manually. If it reports three registrations but Tiny has no wrench, check the installed version, site access and whether this browser exposes both `getTools` and `executeTool`. Reload the page after updating Tiny. There is no simulated WebMCP fallback.

## Try hands-free site tools

In Chrome Standard or Kev, open Tiny’s settings and turn on **Hands-free site tools**. It’s off by default. Only enable it on sites you trust. The two hosted demos share the same [site settings](../../extension/README.md#use-a-sites-webmcp-tools).

1. At [CMC Cinemas](https://cevatkerim.github.io/tiny/), say “I need ticket to low tide after 8pm”. Tiny searches for one seat and finds the 8:15 PM show. Spoken searches marked read-only can run automatically.
2. At [Soundroom](https://cevatkerim.github.io/tiny/soundroom/), say “Add one Apple Drift to my cart.” Check the item and quantity. When Tiny asks, say **Confirm** to add it or **Cancel** to leave the cart unchanged. **Reset** clears the sample cart and search. There’s no checkout.
3. Type either request. Tiny still waits for **Run tool**. The cinema’s “Plan Low Tide at 8:15 for two” also requires **Run tool** to open the visit preview, even by voice.

Standard and Kev match the examples above directly without loading a model. If an English request has no direct match, **Use Kev** lets the Kev edition suggest a tool and fields on your device. Kev suggestions always require **Run tool**.

## How to expose a tool

The [site adapter](webmcp.js) registers the [cinema handlers](program.js) with an abort signal. The [site UI](client.js) reports actual calls and owns the final save button. The [Tiny client](../../extension/webmcp.js) discovers the current document’s tools. By default, the [review panel](../../extension/tool-panel.js) asks the visitor to confirm each call.

Here is a minimal standalone registration for a site that wants to share public opening hours.

```js
const lifetime = new AbortController();
const context = document.modelContext;
if (typeof context?.registerTool === 'function') {
  await context.registerTool({
    name: 'opening_hours',
    description: 'Get the opening hours for a public location.',
    inputSchema: {
      type: 'object',
      properties: { branch: { type: 'string', enum: ['North', 'South'] } },
      required: ['branch'],
      additionalProperties: false,
      'x-tiny-commands': ['when does {branch} open'],
    },
    execute({ branch }) {
      if (!['North', 'South'].includes(branch)) throw new Error('Unknown branch');
      return { branch, opens: branch === 'North' ? '09:00' : '10:00' };
    },
  }, { signal: lifetime.signal });
}
// Call lifetime.abort() when the site no longer offers the tool.
```

A normal WebMCP registration works by name or via the wrench. Both editions can match requests against the tool’s schema. The optional `x-tiny-commands` keyword adds phrase patterns for prefilling fields without a model. Slots can capture an enum member or a number. The cinema uses `{time:pm}` to convert evening times like “eight fifteen” to `20:15`. Other clients can ignore this keyword. Use `annotations.readOnlyHint: true` only for tools that make no changes.

Keep the data returned by tools narrow. Validate all arguments, permissions, availability and prices in your own application. Other clients can call the registered tools without Tiny’s review. Keep final purchases and other irreversible actions behind separate, explicit site confirmation. This example only stores a plan in memory until reload.

## Publish on GitHub Pages

`npm run build:cinema` writes CMC Cinemas to `dist/cinema/` and Soundroom to `dist/cinema/soundroom/`. Both use relative paths. The [manual workflow](../../.github/workflows/cinema-pages.yml) uploads the entire `dist/cinema/` folder. It requires the workflow on the default branch and **Settings → Pages → Source → GitHub Actions**. Choose **Actions → Publish WebMCP demos to GitHub Pages → Run workflow** on the default branch. The deployment job reports the actual URL.

A project has one Pages site. Running this workflow replaces the project’s Pages contents. It does not publish an extension or change the Meridian Worker.

## Automated checks

After building the extension and the cinema, run `npm test` and `npm run test:cinema`. The latter needs Chromium with the WebMCP testing API. It runs the packaged extension scripts with simulated browser grants and real registration and execution. For an unrestricted full Chromium with extension testing support, use `npm run test:native-webmcp` to exercise the toolbar grant and installed extension. Set `CHROME_BIN` if Chromium is outside `/usr/bin/chromium`.
