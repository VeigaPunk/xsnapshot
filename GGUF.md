# Local GGUF inspection

The Local AI tab now inspects a model file already on the user's device, alongside the separate reference-family memory calculator. No runtime dependency or model service is required.

## What it does

- Reads one local prefix, bounded to 16 MiB, using File.slice().arrayBuffer(). A multi-gigabyte model is never loaded in full. A small file's prefix can include tensor bytes; no tensor data is decoded or executed.
- Parses little-endian GGUF v2/v3 header metadata. Reports selected declarations: model name, architecture, file size, context, layers, tensor count, encoding code/label, file kind, experts and shard count/index.
- Skips unselected values without retaining tokenizer strings, prompt templates, provenance URLs or arbitrary metadata. The downloadable JSON never includes the local filename or path.
- Makes shard and possible adapter/metadata-only status explicit. A shard's file size is not a whole-model requirement.
- Keeps inspection in memory for this tab only. Clear/new selection invalidates older reads. Invalid replacement removes stale results. Download is explicit and local.

## Boundaries

This is not a model validator, checksum verifier, runtime compatibility test or malware scan. Tensor headers, weight data and tokenizer content are not validated. File metadata is a claim, not verified provenance.

File size is not loaded RAM/VRAM usage. An encoding label describes majority tensor types and may be mixed precision. No memory-fit verdict, hardware compatibility result, speed forecast or context-extension guarantee is derived from these fields. This inspection does not change the reference-model calculator's assumptions.

Unsupported versions/endian layouts, more than 4,096 keys, metadata beyond the prefix, unsafe integer lengths, more than 1,000,000 values, array nesting over four levels, malformed selected types, duplicate/invalid keys, invalid booleans and non-finite numbers are rejected. Unknown unsigned file-type codes remain visibly unknown. Missing optional fields are not guessed.

## Source

Primary format reference, reviewed 2026-11-07:
https://github.com/ggml-org/ggml/blob/master/docs/gguf.md

The general.file_type mapping is limited to codes documented there (0–18); unrecognized values are preserved as codes without guessing an encoding. Training context is the file's architecture-specific context_length, not a measured runtime limit.

## Verification

Run npm test and npm run build:functions. Run npm run test:browser against the local Pages/R2 server. The GGUF browser scenario covers responsive rendering, actual file selection, local report download, tab switching, failed replacement, retry and clear, with no writes/external requests.

Fixtures are explicitly synthetic metadata, not working model weights. Unit tests check bounded reads on an 80 GiB file-shaped object without loading weights, malformed input, metadata minimization and canceled/replaced asynchronous reads. A real trusted model's architecture/runtime behavior remains a separate local test; the website does not load or execute it.
