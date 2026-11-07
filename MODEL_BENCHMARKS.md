# Imported local-model measurements

The Local AI tab accepts the JSON array from llama-bench -o json. It does not run a model, call a chatbot, download weights, or upload any benchmark data.

## What the numbers mean

Each test's repetitions contain samples_ns. For each repetition, tokens/s = (n_prompt + n_gen) × 1,000,000,000 / duration_ns. The displayed mean is the arithmetic mean of those rates, matching llama-bench's implementation, not total tokens divided by total duration. Sample standard deviation uses n−1 and is unavailable for one repetition. It describes sample variation, not uncertainty about every future run.

Prompt processing, text generation and combined tests have separate labels and filtering. Combined throughput is not standalone generation speed. Prefilled context depth is preserved when recorded; missing depth is not assumed to be zero. Tokenization and sampling are excluded by llama-bench. These are not end-to-end chat latency or time-to-first-token measurements.

The imported labels and timings are unverified. The site cannot prove a benchmark belongs to the current snapshot, authenticate the hardware or reproduce its conditions. No model quality, memory-fit or compatibility verdict is produced. Keep original output for full settings; the downloadable report is a selected summary, not a complete reproducibility manifest.

## Limits and privacy

- JSON array only, not JSONL, CSV or mixed console output. Maximum 2 MiB UTF-8, 256 test records, 1–1,000 timing repetitions per record, 200,000 JSON tokens and 12 nesting levels.
- Positive safe-integer nanosecond timings and bounded token counts are required. Duplicate keys (including escaped equivalents), overflowing JSON numbers and malformed selected fields are rejected.
- Declared embedding-mode tests are rejected rather than presented as text-generation results. Absent optional settings remain unknown.
- If avg_ts or samples_ts exists, it must agree with timing-derived rates within max(0.00001, rate × 0.00003), allowing upstream text rounding without accepting meaningfully inconsistent results.
- Retains only selected model/hardware labels, settings and aggregate timing statistics. Model paths, input filename, arbitrary fields and raw samples are not included in downloads. Labels are still user-supplied text; review them before sharing a report.
- State stays in the tab. Clear or a newer selection invalidates pending reads; invalid replacements remove stale results. Download is an explicit local action.

## Producing a real local result

Use a trusted installed llama.cpp build and a model whose source/license you have reviewed. Consult the build's own help before running. For a typical build, choose a fresh output filename and run locally:

    ./build/bin/llama-bench -m '/path/to/trusted-model.gguf' -p 512 -n 128 -r 5 -o json > llama-bench.json

This website never runs the command. Record model precision, runtime build, device/offload settings, threads, batch sizes, context depth, power/thermal state and background workloads. Do not compare different workload types as if they were the same measurement.

Primary references reviewed 2026-11-07:
- https://github.com/ggml-org/llama.cpp/tree/master/tools/llama-bench
- https://github.com/ggml-org/llama.cpp/blob/master/tools/llama-bench/llama-bench.cpp (get_ts, avg_ts and stdev)

## Verification

Parser tests include the upstream README's published JSON timing example, synthetic mean/standard-deviation cases, malformed input, strict JSON, minimization and missing data. DOM tests exercise filtering, empty results, replacement, clear/cancellation, inert labels and download failure. Chromium tests cover the file/report workflow at desktop, 390px and 320px without external requests or writes. Fixtures are explicitly synthetic and never presented as the user's hardware results.
