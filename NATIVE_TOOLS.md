# Built-in tools and evidence

All calculations run locally in the browser. The only snapshot upload is the
existing explicit, reviewed JSON publish action. Benchmark files, calculation
inputs and checklist downloads are not uploaded. No AI handoff or paid API is
implemented.

## Model memory

The reference cards checked on 2026-11-07 are Qwen3-4B (4.0B parameters) and
Qwen3-8B (8.2B). These are named reference models, not a claim to be the newest
models or a complete model catalog:

- https://huggingface.co/Qwen/Qwen3-4B
- https://huggingface.co/Qwen/Qwen3-8B
- https://huggingface.co/docs/accelerate/usage_guides/model_size_estimator

Idealized weight bytes = parameters × bits / 8. GiB uses 2^30 bytes. Quantization
metadata, mixed precision, runtime allocation, KV cache, context length and
batch size change actual requirements. Editable defaults of 2 GiB runtime/system
reserve and 1 GiB KV cache are assumptions, not measured requirements. The budget
starts from recorded VRAM, or recorded total RAM if VRAM is unknown. Users must
adjust it to free usable memory and verify runtime/device support separately.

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

Import a single UTF-8 column headed `frametime_ms`, with 100–200,000 positive
millisecond values, each <=60,000. Limit 5 MiB. No timestamps or arbitrary columns
are inferred. Average FPS = 1000 × frame count / total frame milliseconds.
1% low FPS = 1000 / mean of the slowest ceil(N × .01) frame times. Definitions
vary across tools; this one is stated in the UI. It describes the imported run
only. The built-in 60 FPS sample is synthetic and labeled as such.

## Rebuild

The checklist includes the snapshot's explicit package list and config index.
It does not include file bodies, secrets or personal data backups, and is not a
shell script. It calls for verified backups, selective restore and a new capture.
