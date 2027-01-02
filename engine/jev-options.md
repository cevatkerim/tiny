# Decisions on the device

[TypeSafe’s enterprise FAQ](https://typesafe.ai/enterprise) describes Jev as hosted only. [OpenRouter’s catalog](https://openrouter.ai/api/v1/models?output_modalities=decisions) marks `typesafe/jev-1.16` as closed-weight. The TypeSafe SDK and our [OpenRouter matcher](jev.js) call a service.

The closest open-source alternative I found is [open-jev](https://github.com/nico-martin/open-jev) (MIT) with a [Kev](https://github.com/jaredpalmer/kev) decision model. Give it a command and a list of choices at runtime. It returns a distribution over those choices in one forward pass. The model can also score other kinds of typed questions.

## What the optional Chrome and Safari editions run

[Tiny Assistant · Kev](../extension/README.md) includes [Kev Browser Use](https://github.com/arbazsiddiqui/kev-browser-use), an Apache-2.0 browser-control fine-tune of Kev 0.6B. The [pinned ONNX export](https://huggingface.co/arbazsiddiqui/kev-0.6b-browser-use-ONNX/tree/e5a27a360cc42c8bebce3bfd62a8c15edf48c324) is about 348 MB before the tokenizer and runtime. All code and weights ship in the ZIP.

[The page selector](selection.js) removes duplicate labels and ranks candidates. The [extension adapter](../extension/local.js) passes the first ten to the local worker. [The decision function](kev.js) adds a “none” option, keeps roles where needed for disambiguation and declines scores below 0.60. This is an experimental cutoff. The score is relative to the options, and is not an estimate of overall accuracy. When Kev abstains, local word matching can still select a control. A model choice alone never triggers navigation or a button click.

The [worker](../extension/kev/worker.js) runs Transformers.js 4.3.0 with the WASM-only ONNX Runtime entry point. The default combined WebGPU/WASM build lacked a required quantized gather kernel in our Chromium test. The dedicated WASM build ran the original model unmodified. It can use up to four threads in a cross-origin isolated context and one otherwise.

Transformers.js checks file sizes before loading a model to report progress. The [packaged file reader](../extension/kev/packaged.js) answers the external weights probe with the byte count verified at build time. It opens the 347 MB file only when the worker consumes the body. The browser can discard Safari’s background page while idle, so the next paraphrase may require another cold start. Direct control matches skip Kev.

## What we measured

For the v0.9.3 Safari test build, we ran the [Meridian fixture](../tests/extension-kev.js) with Playwright WebKit 27.2 on Linux x86-64, simulated extension APIs and one WASM thread. The fixture omitted model lengths and served only loopback requests. For each build, three fresh browser sessions tried “Search”, then “I want to look up keywords” twice with three candidates. The direct match skipped Kev. Both paraphrases highlighted Search without opening it.

The original patch requested the weights twice per cold start. Deferring the file read until the worker consumed the body reduced that to one request. Median time from submitting the first paraphrase to highlighting Search fell from 46.9 s to 15.2 s. The updated build took 14.3–18.2 s cold and 4.9–6.2 s warm. These small samples exclude speech. Native Safari’s file access, memory use and background suspension still need testing on a Mac.

In a separate WebKit test with synthetic speech, TinyASR sometimes ended the same command with an ellipsis. That changed Kev’s decision from a match to an abstention. Tiny now strips trailing periods and ellipses from Kev’s input only. Debug keeps the original transcript and the 0.60 cutoff stays in place.

Run `npm run package:safari-kev` and `npm run test:safari-kev` with Playwright WebKit installed. The test checks the number of weight requests, the highlighted target, abstention and recovery after an event page restart. Timings are diagnostic and vary with the machine.

In a local Chromium fixture running the packaged extension scripts with three buttons, “where can I compare costs” highlighted **Compare prices** at a 90% top score. “show me my invoices” produced **none** with a 99% top score. The model took 7.2 seconds to load and 2.2 and 1.5 seconds for those decisions on the test VM. Times exclude speech. The fixture simulated Chrome permissions, and all inference ran locally. Try `npm run test:kev` after packaging.

An additional four-command smoke test also found **Help** but missed “search for a gift” when **Search catalog** was present. A [generic Kev 0.6B q4 export](https://huggingface.co/onnx-community/kev-0.6b-ONNX/tree/5a827091b3d58fe4fdfc02a5a5b2ce364047d678) recognized all four with a longer prompt. It also missed the gift request with the short prompt. This tiny sample cannot establish a winner. The browser fine-tune’s [author reports](https://huggingface.co/arbazsiddiqui/kev-0.6b-browser-use) 36.1% element accuracy with ten candidates per step on a Mind2Web evaluation, compared with 47.9% for hosted Jev.

## Smaller alternative

[DeBERTa v3 xsmall zero-shot](https://huggingface.co/MoritzLaurer/deberta-v3-xsmall-zeroshot-v1.1-all-33) is an MIT-licensed English classifier. It scores an entailment hypothesis for each label. Its quantized graph and tokenizer total about 96 MB. A separate local Chromium test with four labels took roughly 0.13–0.39 seconds per warm classification. It did well on simple billing and team requests and was less reliable with implicit goals. Its scores and task differ from Kev’s. Neither extension ships this classifier.
