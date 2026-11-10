# Built-in tools and evidence

All calculations run locally in the browser. The only snapshot upload is the
existing explicit, reviewed JSON publish action. Benchmark files, calculation
inputs and checklist downloads are not uploaded. No AI handoff or paid API is
implemented.

## Model memory

Reference family checked on 2026-11-07: Qwen3-0.6B (0.6B parameters),
Qwen3-1.7B (1.7B), Qwen3-4B (4.0B), Qwen3-8B (8.2B), Qwen3-14B
(14.8B), Qwen3-32B (32.8B). These are named dense reference models, not the
newest-model catalog or a quality ranking. Each UI row links its official card
at https://huggingface.co/Qwen/Qwen3-{size}; selected models also link the
official config.json.

Architecture facts from those configurations: 28/28/36/36/40/64 layers
respectively, 8 KV heads, 128 dimensions per head, no sliding window.
The full-attention cache calculation is:

- Idealized weight bytes = parameters × bits / 8.
- KV bytes = 2 × layers × KV heads × head dimension × context tokens ×
  concurrent sequences × bytes per cache value.
- Total = idealized weights + calculated KV cache + editable reserve.
- GiB uses 2^30 bytes. Context includes prompt and output. The UI caps context at
  32,768, the native length stated in the cards, without assuming YaRN setup.

Sources: https://huggingface.co/docs/transformers/cache_explanation and
https://huggingface.co/docs/accelerate/usage_guides/model_size_estimator .
These are arithmetic estimates, not allocations measured by a runtime.
Quantization metadata, mixed precision, tensor padding, runtime allocations and
offload change real memory. 8-bit cache support must be verified in the chosen
runtime. The 2 GiB reserve is an editable assumption. The budget starts from
recorded VRAM, or total RAM if VRAM is unknown; do not add RAM and VRAM together.
Users must verify free memory and exact GPU/OS/driver support. Link:
https://docs.ollama.com/gpu . No automatic compatibility or speed claim is made.

## Gaming references

- Counter-Strike 2: https://store.steampowered.com/app/730/CounterStrike_2/
- Cyberpunk 2077 Update 2.0+:
  https://support.cdprojektred.com/en/cyberpunk/pc/sp-technical/issue/1556/cyberpunk-2077-system-requirements
- Linux compatibility caveats:
  https://partner.steamgames.com/doc/steamhardware/proton?l=english

The UI shows source and check date. RAM/VRAM comparisons cover capacity only;
matching capacity does not establish CPU/GPU equivalence. Publisher 30/60 FPS
profiles are clearly labeled as reference targets, not this PC's predicted FPS.
There is no verified comparable-hardware benchmark corpus, so no predicted FPS
is fabricated. Game versions, settings, resolution, RT, upscaling, driver and OS
must accompany any real measured result. Linux anti-cheat support is separate.

## Measured frame-time CSV

Two explicit formats are accepted, with no inferred units:

1. Single UTF-8 column headed `frametime_ms`.
2. PresentMon CSV with `Application`, `ProcessID`, `SwapChainAddress` and
   `MsBetweenPresents`. Extra columns are ignored. Quoted comma-containing
   values are supported, multiline fields are rejected. Process and swap-chain
   identity must be consistent across the whole file. Mixed streams are rejected.
   One initial zero interval is excluded and disclosed; other zero/invalid
   intervals fail validation.

PresentMon source checked 2026-11-07:
https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md#csv-columns
Its MsBetweenPresents metric is time between Present() calls, not displayed
frame duration. Results are therefore labeled **present rate (Hz)**, not
displayed FPS. Dropped presents can be included and generated frames are not
inferred. This is a local analyzer, not a game-performance forecast.

Both formats require 100–200,000 positive millisecond intervals <=60,000, within
5 MiB. Average rate = 1000 × interval count / total interval milliseconds.
1% low rate = 1000 / mean of the slowest ceil(N × .01) intervals. Median and p99
use nearest-rank percentiles. The histogram counts intervals in explicit
millisecond buckets; it does not classify playability.

A user-triggered JSON report download includes entered context, aggregate
statistics, assumptions and synthetic status. It excludes raw CSV rows and
process identifiers. Neither CSV nor report is uploaded. The built-in 60 FPS
example remains synthetic and clearly labeled. Results from real user files
are not independently authenticated.

A local file that fails to parse (GGUF metadata, llama-bench JSON, a
frame-time CSV, a comparison snapshot, or a measured-run CSV) is reported as a
field error: the tool shows a "Check:" message beside the control and marks the
control `aria-invalid`, and the message is not presented as a readout. Nothing
about the previous result is implied; the file stayed local.

Before a file is chosen, the GGUF and llama-bench inspectors show a short
placeholder sentence in place of a result, like the Gaming and Changes tools;
their result box is framed and labelled "Readout" only when it holds a result.

## Rebuild

The checklist includes the snapshot's explicit package list and config index.
It does not include file bodies, secrets or personal data backups, and is not a
shell script. It calls for verified backups, selective restore and a new capture.

## Before/after comparison

The Changes tab compares a locally selected xsnapshot/v1 JSON with the open
capture. Direction is explicit and can be reversed. JSON size, duplicate-key,
depth and schema checks reuse the existing importer gates. Privacy findings are
disclosed but do not prevent a local-only comparison. No second snapshot is
uploaded, fetched remotely or persisted.

System comparison covers CPU, GPU, total RAM/VRAM, OS, kernel and recorded desktop
environment. Missing/unsupported values are not confirmed changes. Exact memory
values are compared before display rounding. Packages are compared by package
name and recorded version within a selected all/explicit/foreign inventory.
Missing, malformed or duplicate inventories are unavailable, not empty.
Package inventory is bounded at 20,000 entries; config index at 4,096.

Config comparisons use the captured redacted-file SHA-256 fingerprint and safe
relative path. An index addition/removal is not proof of a filesystem
addition/deletion; capture scope can differ. Missing fingerprints remain unknown.
There are no file bodies and no inference about causes, speed, successful
restoration or whether both snapshots came from the same real machine.

Rendering starts with 50 change rows, supports filtering and explicit pagination.
Clear/replacement invalidates older pending reads. A user-triggered local JSON
download includes recorded differences and limitations, not arbitrary original
snapshot fields. The app never applies any listed change.


## Comparing two measured runs

The Gaming tab can retain one named imported run as a baseline, then compare a
second import. Only aggregate statistics and explicitly entered context are
retained in this tab. No CSV rows, process identities or filenames enter the
comparison report. Reloading or clearing removes the baseline; a local report
download is an explicit user action.

Comparison is disabled for a built-in synthetic run, missing context, invalid
summaries or differing metrics. In particular, PresentMon application present
rate cannot be compared to a generic frame-duration FPS measurement. Before
numeric differences appear, users must confirm comparable conditions. A new
file, changed description or replacement baseline clears that confirmation.
This is the user's assertion, not automatic verification of test conditions.

The comparison shows the supplied baseline/current average rate, 1% low rate
and p99 interval. Absolute change = current - baseline. Percentage change =
(current / baseline - 1) * 100. Baseline/current interval counts and durations
remain visible, including when they differ. Neither a two-run delta nor a
matching label establishes causality, statistical significance or repeatability.
The UI asks users to repeat runs, match test scope and capture options, and
record the intended change. It makes no improved-rig or future-FPS claim.

PresentMon metric definitions were rechecked against its primary README on
2026-11-07. This feature does not download or run PresentMon, recommend an
unsigned binary, or create a benchmark database. It analyzes files the user
already chose locally.
