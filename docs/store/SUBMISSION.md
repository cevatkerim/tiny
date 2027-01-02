# Tiny Assistant Standard · Chrome Web Store submission

**Target release 0.10.0.** Upload only the built `Tiny-Assistant-Chrome.zip`. The submission kit, source tree, screenshots and Kev edition do not belong inside the extension upload.

Download `Tiny-Assistant-Store-kit.zip` separately. Extract the kit to find `Chrome-description.txt` and `Chrome-test-instructions.txt` ready to paste. The five Chrome images are in `docs/store/assets/`. Use the [Firefox submission notes](FIREFOX.md) and [macOS Safari submission notes](SAFARI.md) for other stores. All three editions share a [privacy policy](PRIVACY.md).

## Dashboard handoff

1. Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole/). Select the correct publisher and existing store item, or **New item** for a first submission. Verify the publisher’s identity, registered contact, support address and any regional trader requirements.
2. Upload the Standard ZIP. The archive root must contain `manifest.json`. Check the displayed name, version and requested permissions. An update needs a higher version than the previously uploaded package.
3. Use [the listing copy and five image files](LISTING.md). Use the three screenshots in numbered order. [Store image guidance](https://developer.chrome.com/docs/webstore/images) and [listing fields](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) explain the formats.
4. Review [the privacy responses](DISCLOSURES.md). Confirm the publisher’s actual data practices and the website’s hosting and log retention settings. Confirm the [policy URL](https://tiny-assistant-meridian.k-324.workers.dev/privacy) is public, accurate and accessible without sign-in. Review the Limited Use statement before certifying. The policy currently points people to public GitHub Issues for general questions. Confirm that channel is monitored and supply a private contact for sensitive requests.
5. Add [review instructions](REVIEW.md). No credentials are needed for built-in features. If the review team requests access to optional paid matching, use the dashboard’s private channel and an approved limited test account. Keep keys out of the package, listing and screenshots.
6. Confirm the intended audience, price, regions, visibility and publication timing with the publisher. Review any paid-feature disclosure for the optional third-party API. Check the listing preview, then have the authorized publisher submit it for review.

## Reproduce the package and artwork

From the project root, use Node.js 24, npm, curl, zip and Chromium. Set `CHROME_BIN` to the browser executable if it differs from `/usr/bin/chromium`. The first package build fetches pinned model files and license notices.

```sh
npm ci
npm ci --prefix extension/kev --ignore-scripts
npm run package:extension
npm run test:extension
node scripts/store-assets.js
```

The package is `portable/Tiny-Assistant-Chrome.zip`. The [asset script](../../scripts/store-assets.js) writes the [store images](assets/) only. It renders the project SVG as a 128 × 128 icon with 96 × 96 artwork, plus a 440 × 280 promotional tile. If the logo changes, copy the new store icon to `extension/icon128.png` before rebuilding the final ZIP. Keep the two icons identical.

All three 1280 × 800 screenshots show the built extension with the project’s sample Meridian pages served locally. The Playwright fixture simulates browser grants and tab events. The third image places unscaled captures of the actual page and Debug panel next to each other. No live provider connection or personal data is needed.

## Final checks

- Install the exact ZIP contents in a clean Chrome profile and follow the [review steps](REVIEW.md). Verify the real toolbar, microphone permission, single-tab fallback, site revocation, restart and data clearing. The Chromium fixture cannot verify Chrome’s native prompts.
- On a sample page, verify that a dismissed or expired highlight cannot be clicked. Check that the screenshot preview shows the intended tab, that **Close** discards the image and that only **Save PNG** writes a file.
- Keep all license notices in the archive. Check the final package against [the project licensing notes](../LICENSING.md) and verify that no credentials, test files or alternate models were included.
- Confirm public contact and policy links, provider disclosures and any required publisher certifications before submission. This kit records no store approval or submission.
