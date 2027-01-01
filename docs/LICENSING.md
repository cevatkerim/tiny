# Licensing and release checklist

## Original work

The repository currently has no project-wide license. The files in [`public/licenses/`](../public/licenses/) cover specific dependencies. Publishing source, or setting `private: true` in npm, grants no general permission to reuse the original application code.

**Recommendation — [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) for the original code.** This assumes the goal is to let people self-host Tiny, build extensions and embed the widget in commercial web applications. Apache 2.0 allows that use, includes an express contributor patent grant and uses the same terms as several bundled models. The dependencies allow a choice of project license.

| Priority | Candidate | Implication |
| --- | --- | --- |
| Easy integration and explicit patent terms | Apache 2.0 | Recipients can ship modified versions under the license conditions. They must preserve applicable notices and identify modified files. |
| Minimal paperwork | [MIT](https://opensource.org/license/mit) | Short notice and few conditions. Its text lacks an express contributor patent grant. |
| Keep changes to distributed source files open | [MPL 2.0](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) | File-level copyleft requires making covered source available when distributing modified software. This adds obligations for people bundling the widget. |

Before announcing a license, verify contributor rights, add the approved text at the repository root and state its scope in the README and package metadata. Explicitly decide how to license original documentation, examples, screenshots and artwork. Keep third-party materials and the demo recording separate. This guide grants no license.

## What ships

| Component | Source and terms | Where to keep the notices |
| --- | --- | --- |
| Speech engine and English, Russian and Ukrainian pack | Both WASM variants and `en-ru-uk.tzf.gz` match [TinyASR at 82df8aa](https://github.com/dkaraush/tinyasr/tree/82df8aaa266baacd80f54f80459028dd24e55b31). The [model card](https://huggingface.co/TelegramMessenger/TinyASR) and library specify Apache 2.0. | [tinyasr.txt](../public/licenses/tinyasr.txt) |
| Voice activity detector | [Silero VAD](https://github.com/snakers4/silero-vad/blob/master/LICENSE), included as `silero_vad.onnx.gz` from the same TinyASR revision. MIT. | [silero.txt](../public/licenses/silero.txt) |
| Icons and fonts | [Lucide](https://lucide.dev/license) uses ISC and includes Feather icons under MIT. [Inter](https://github.com/rsms/inter) in the recorder and [Albert Sans](https://github.com/usted/Albert-Sans) in the extension use SIL OFL 1.1. | [Both icon notices](../public/licenses/lucide.txt), [Inter OFL](../public/licenses/inter.txt) and the extension’s `licenses/albert-sans.txt` from Fontsource. |
| Local search in both editions | [Xenova’s quantized ONNX conversion](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9) of [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [Transformers.js](https://github.com/huggingface/transformers.js) and [Tokenizers.js](https://github.com/huggingface/tokenizers.js) use Apache 2.0. [Hugging Face Jinja](https://www.npmjs.com/package/@huggingface/jinja) uses MIT. | `licenses/minilm.txt` |
| Extension inference runtime | [Microsoft ONNX Runtime](https://github.com/microsoft/onnxruntime/tree/8d85527a010e294a26b274749f74294b2a32cec5) Web, common code and WASM use MIT and include separately licensed components. | Keep `licenses/onnxruntime.txt` and the complete `licenses/onnxruntime-third-party.txt` together. |
| Kev edition only | [Kev Browser Use ONNX](https://huggingface.co/arbazsiddiqui/kev-0.6b-browser-use-ONNX/tree/e5a27a360cc42c8bebce3bfd62a8c15edf48c324) builds on [Kev](https://huggingface.co/jaredpalmer/kev-0.6b) and [Qwen3](https://huggingface.co/Qwen/Qwen3-0.6B-Base). Their cards declare Apache 2.0. [open-jev](https://github.com/nico-martin/open-jev) uses MIT. | `licenses/kev.txt` |
| Generated JavaScript helpers | Vite and Rolldown use MIT. The release includes the relevant Rollup and esbuild notices from Rolldown. | [build-tools.txt](../public/licenses/build-tools.txt) |

Model licenses cover the supplied files. The builds do not distribute upstream training corpora. Consult each dataset’s terms before reusing data, including [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) for TinyASR and [Mind2Web](https://huggingface.co/datasets/osunlp/Mind2Web) and [WebChain](https://huggingface.co/datasets/webagentlab/WebChain) for Kev Browser Use.

The local server uses [ws](https://github.com/websockets/ws) under MIT. [Playwright Core](https://github.com/microsoft/playwright) is an Apache 2.0 test dependency. If distributing a server, browser or development environment, review its installed dependencies and include their notices too.

Hosted models accessed through [OpenRouter](https://openrouter.ai/terms), [OpenAI](https://openai.com/policies/service-terms/) or [Mistral](https://legal.mistral.ai/terms/) remain subject to provider terms. Their weights are absent from these packages.

## Demo recording

[`public/sample.wav`](../public/sample.wav) is synthetic English speech generated with Sound. The audio matches the first 15 seconds of the original 30-second stereo WAV after conversion to mono 16 kHz PCM. The original file’s SHA-256 is `c65b200c0c678e9c53d6b49d13502d789a1c855e05b0a4ba91948e8ef2b1456c`.

**Before public redistribution**, retain evidence of the generation terms and verify they allow supplying the audio file for reuse. The source digest establishes provenance only. If those rights are unclear, replace it with a cleared recording and update the browser tests. The sample ships in the source tree, recorder and portable recorder HTML. The widget and extension builds omit it.

## Release checks

1. **Verify the inputs.** Run `node scripts/check-assets.js`. The [extension build](../extension/kev/build.js) also verifies model files and ONNX Runtime notices. Review licenses whenever revisions or either npm lockfile change. Refresh the static notices for icons, fonts and generated helpers as needed.
2. **Preserve upstream terms.** Include Apache 2.0, retain applicable attribution and any required upstream `NOTICE` text, and mark modified upstream files prominently. Keep MIT and ISC copyright and permission notices intact. Keep each font’s copyright and OFL text with it, respect reserved names on modifications and avoid selling font files by themselves.
3. **Inspect the deliverables.** Keep `dist/licenses/` with the recorder. Serve `dist/widget/licenses.txt` alongside the widget, even when embedding just the module. The widget Worker serves `/licenses.txt`. The two offline HTML builds embed the notices as plain text. Check that each full extension ZIP and update ZIP includes the matching `licenses/` directory, including `kev.txt` for Kev.
