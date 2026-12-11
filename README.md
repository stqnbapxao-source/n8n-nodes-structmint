# `n8n-nodes-structmint`

Official MIT **n8n community node** (`usableAsTool: true` for n8n AI Agents) connecting n8n workflows directly to StructMint pay-per-event Apify Actors:

- **Bulk Media Downloader (`structmint~bulk-file-media-downloader`)**: Bulk download images/documents, deduplicate by SHA-256, resize & convert to WebP/AVIF/JPEG, and package `ARCHIVE.zip` + `MANIFEST.csv` (`7.55s` for `55 -> 50` unique 1200px WebP in the Dec 8 benchmark).
- **Dataset & CSV/Excel Deduplicator (`structmint~dataset-lead-dedupe-normalizer`)**: Merge/deduplicate up to `50,000` rows by custom SKU/email/domain keys, preserve leading-zero SKUs like `"00105"` as strings, and export clean `OUTPUT.csv` + `OUTPUT.xlsx` (`3.15s` for `10,000 -> 7,200` rows in the file exports).
- **Audio & Podcast Transcriber (`structmint~audio-podcast-transcriber`)**: Transcribe MP3/MP4/WAV, Drive/Dropbox links, or Podcast RSS feeds into clean text, `.srt`, `.vtt`, Markdown & token-bounded RAG chunks via pre-baked INT8 Whisper (`59.1-min` episode to `8,678` words and `46` RAG chunks in 9 min 5 sec).
- **PDF Table Extractor & Change Diff (`structmint~pdf-structured-tables-watch`)**: Deterministic CSV, JSON, page-cited Markdown & cross-edition row/cell diffing across bordered, whitespace, and rotated tables (`$0.006` flat per PDF).

## Zero Subscriptions · Built-In Per-Run Spend Caps

Use your **Apify API token** stored in an n8n credential. Launch operations set a hard `maxTotalChargeUsd` limit for each run.

Each launch operation submits one Apify run per input item, then waits up to 25 seconds for that run by ID. The output includes `runId`, `consoleRunUrl`, the last observed Apify `status`, and an `outputState`.

| Output state | How to continue |
| --- | --- |
| `COMPLETE` | Read up to 1,000 preview rows. For Catalog, check `datasetCoverage` before handing off the full Dataset. |
| `PENDING` or `STATUS_UNAVAILABLE` | Select **Read Existing Run** and enter the returned run ID. In a workflow, pass `{{ $json.runId }}` to **Existing Run ID** after a Wait node. |
| `RESULT_UNAVAILABLE` | Use **Read Existing Run** with the same ID to retry reading, or open the completed run's Storage tab. |
| `FAILED` | Review the run log and charges before retrying. |

If Apify did not confirm submission, check the Actor's Runs page before executing this node again. Re-executing the node can start another paid run.

**Read Existing Run** uses the same credential to read status and, after success, a Dataset preview. It also returns the original receipt and file links. It makes no Actor launch request. For Catalog Excel, use `artifacts.cleanedXlsx` when Excel export was selected, or open the original run's Storage tab. A cap can limit stored Dataset rows while the workbook still contains all cleaned rows. [Check Dataset coverage before handing off those rows](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit#turn-a-catalog-csv-into-a-webp-zip).

For CSV/Excel Deduplicator runs, `datasetCoverage` compares the total rows stored in the Dataset with `OUTPUT.data.uniqueCount`. In n8n, use an If node to check `{{ $json.datasetCoverage?.status === 'READY' }}` before passing `{{ $json.datasetCoverage.sourceDatasetId }}` to an Actor or a downstream import. The existing `datasetId` and `items` fields still identify the original Dataset and its preview. For any other coverage status, follow `nextAction` and check the original run or use the exported file when available. A preview and its row count are useful for inspection, even when the complete Dataset is ready.

Check [the estimated customer charges for the benchmark workloads](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit#estimate-the-december-8-scale-examples) before reproducing the video. The benchmark report lists the measured platform usage of the original runs.

## Demo Video (1080p · Dec 8 Live Cloud Benchmarks)

[![StructMint Dec 8 Live Benchmark Walkthrough](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/thumbnail-1280x720.png)](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/structmint-scale-proof-demo-1080p.mp4)

Watch or download the full 68-second 1080p MP4 walkthrough: [structmint-scale-proof-demo-1080p.mp4](https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.0/structmint-scale-proof-demo-1080p.mp4)

## Links & Live Scale Proofs

- [Try a small Apify example with a $0.01 run cap](https://stqnbapxao-source.github.io/structmint-b2b-automation-kit/#apify-samples).
- Workflow templates & MCP server repo: https://github.com/stqnbapxao-source/structmint-b2b-automation-kit
- Live Dec 8 benchmark outputs (8 artifacts): https://huggingface.co/datasets/Structmint/pdf-tables-and-podcast-rag-eval-samples/tree/main/scale-proof-2026-12-08

## Install from npm (Recommended — n8n Community Nodes)

1. In your n8n dashboard, open **Settings → Community Nodes → Install** and enter `n8n-nodes-structmint`.
2. Or install via CLI inside your n8n community-nodes folder from [npmjs.com/package/n8n-nodes-structmint](https://www.npmjs.com/package/n8n-nodes-structmint):

```sh
n8n_nodes_dir="${N8N_USER_FOLDER:-$HOME}/.n8n/nodes"
mkdir -p "$n8n_nodes_dir"
npm install --prefix "$n8n_nodes_dir" --omit=peer n8n-nodes-structmint
```

## Install on Self-Hosted n8n (Direct Tarball — `v0.1.3`)

No npm registry token needed — install the pre-built package (`dist/index.js` + bounded `waitForFinish` + `runId` receipts) directly inside your n8n community-nodes folder (`~/.n8n/nodes` or `$N8N_USER_FOLDER/.n8n/nodes`):

```sh
n8n_nodes_dir="${N8N_USER_FOLDER:-$HOME}/.n8n/nodes"
mkdir -p "$n8n_nodes_dir"
npm install --prefix "$n8n_nodes_dir" --omit=peer \
  https://github.com/stqnbapxao-source/n8n-nodes-structmint/releases/download/v0.1.3/n8n-nodes-structmint-0.1.3.tgz
```

Restart n8n and select **StructMint** in the node picker. Add a **StructMint (Apify API)** credential and set a hard `maxTotalChargeUsd` spend cap before starting an Actor. See the [tested n8n installation & run-recovery guide](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit/blob/main/README.md#install-the-structmint-node-on-self-hosted-n8n) (including recovery workflows for [Bulk Media](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit/blob/main/workflows/n8n/10-bulk-media-downloader-webp-to-r2-s3.json), [Podcast RAG](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit/blob/main/workflows/n8n/11-podcast-rss-whisper-to-rag-markdown.json), and [Catalog XLSX](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit/blob/main/workflows/n8n/17-catalog-csv-to-excel-dedupe.json)).

## Try the installed node

[Import the native two-row catalog sample](https://github.com/stqnbapxao-source/structmint-b2b-automation-kit/blob/main/workflows/n8n/20-native-catalog-sample.json), select your **StructMint (Apify API)** credential and run it once. The sample sets a $0.01 cap. Keep `runId`, and open `consoleRunUrl` to download `OUTPUT.xlsx` from the completed run.

## Local Build & Verification

```bash
npm install
npm run build
npm test
```
