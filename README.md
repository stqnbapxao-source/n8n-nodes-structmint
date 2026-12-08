# `n8n-nodes-structmint`

Official MIT **n8n community node** (`usableAsTool: true` for n8n AI Agents) connecting n8n workflows directly to StructMint pay-per-event Apify Actors:

- **Bulk Media Downloader (`structmint~bulk-file-media-downloader`)**: Bulk download images/documents, deduplicate by SHA-256, resize & convert to WebP/AVIF/JPEG, and package `ARCHIVE.zip` + `MANIFEST.csv` (`7.55s` for `55 -> 50` unique 1200px WebP, `$0.00404` total in live Dec 8 scale proof).
- **Dataset & CSV/Excel Deduplicator (`structmint~dataset-lead-dedupe-normalizer`)**: Merge/deduplicate up to `50,000` rows by custom SKU/email/domain keys, preserve leading-zero SKUs like `"00105"` as strings, and export clean `OUTPUT.csv` + `OUTPUT.xlsx` (`3.15s` for `10,000 -> 7,200` rows, `$0.00649` total).
- **Audio & Podcast Transcriber (`structmint~audio-podcast-transcriber`)**: Transcribe MP3/MP4/WAV, Drive/Dropbox links, or Podcast RSS feeds into clean text, `.srt`, `.vtt`, Markdown & token-bounded RAG chunks via pre-baked INT8 Whisper (`59.1-min` episode -> `8,678` words & `46` RAG chunks in `9.09m`, `$0.11566` total).
- **PDF Table Extractor & Change Diff (`structmint~pdf-structured-tables-watch`)**: Deterministic CSV, JSON, page-cited Markdown & cross-edition row/cell diffing across bordered, whitespace, and rotated tables (`$0.006` flat per PDF).

## Zero Subscriptions · Built-In Per-Run Spend Caps

Every operation authenticates using your personal **Apify API token** (`$5/month` free Apify credit covers hundreds of runs) and enforces a hard `maxTotalChargeUsd` limit server-side per run.

Each node execution submits one Apify run per input item, then waits up to 25 seconds for that run by ID. The output includes `runId`, `consoleRunUrl`, the last observed Apify `status`, and an `outputState`.

| Output state | How to continue |
| --- | --- |
| `COMPLETE` | Use the preview of up to 1,000 Dataset items or open the run to access the full output. |
| `PENDING` or `STATUS_UNAVAILABLE` | Use the returned run ID to check the existing run. A workflow can use an n8n Wait node followed by an authenticated HTTP Request to `GET /v2/actor-runs/{runId}`. Read the Dataset once the run status is `SUCCEEDED`. |
| `RESULT_UNAVAILABLE` | Open the completed run or try reading its Dataset again. |
| `FAILED` | Review the run log and charges before retrying. |

If Apify did not confirm submission, check the Actor's Runs page before executing this node again. Re-executing the node can start another paid run.

## Demo Video (1080p · Dec 8 Live Cloud Benchmarks)

[![StructMint Dec 8 Live Benchmark Walkthrough](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/thumbnail-1280x720.png)](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/structmint-scale-proof-demo-1080p.mp4)

Watch or download the full 68-second 1080p MP4 walkthrough: [structmint-scale-proof-demo-1080p.mp4](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/structmint-scale-proof-demo-1080p.mp4)

## Links & Live Scale Proofs

- Try 1-click free-tier presets & examples: https://stqnbapxao-source.github.io/structmint-b2b-automation-kit/#apify-samples
- Workflow templates & MCP server repo: https://github.com/stqnbapxao-source/structmint-b2b-automation-kit
- Live Dec 8 benchmark outputs (8 artifacts): https://huggingface.co/datasets/Structmint/pdf-tables-and-podcast-rag-eval-samples/tree/main/scale-proof-2026-12-08

## Install on Self-Hosted n8n (Direct Tarball — `v0.1.1`)

No npm registry token needed — install the pre-built package (`dist/index.js` + bounded `waitForFinish` + `runId` receipts) directly in your n8n community nodes directory or via npm:

```bash
npm install https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.1/n8n-nodes-structmint-0.1.1.tgz
```

Or follow the [n8n self-hosted setup guide](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit#install-the-structmint-node-on-self-hosted-n8n) to import pre-built workflows using standard n8n nodes.

## Local Build & Verification

```bash
npm install
npm run build
npm test
```
