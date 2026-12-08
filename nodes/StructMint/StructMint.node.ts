import {
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import {
	buildActorPayload,
	formatRunResponse,
	validateMaxTotalChargeUsd,
	type ApifyRunMetadata,
	type StructMintOperation,
} from './StructMintClient';

/**
 * Official n8n node (usable as a native AI Agent tool) for StructMint Actors on Apify.
 */
export class StructMint implements INodeType {
	/** Node UI metadata, AI Agent tool flag, credentials, and typed properties. */
	description: INodeTypeDescription = {
		displayName: 'StructMint',
		name: 'structMint',
		icon: 'file:structmint.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description:
			'Run StructMint Apify Actors: bulk media WebP/R2/ZIP downloads, 50k CSV/Excel deduplication, Whisper podcast RAG transcription, and PDF table diffing.',
		defaults: {
			name: 'StructMint',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'structMintApifyApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Audio & Podcast Transcriber (Whisper RAG)',
						value: 'audioTranscribe',
						description: 'Transcribe podcast RSS or audio URLs to SRT, VTT, Markdown, and RAG chunks',
						action: 'Transcribe audio or podcast RSS feeds',
					},
					{
						name: 'Bulk Media Downloader (WebP / ZIP / R2 / S3)',
						value: 'bulkMedia',
						description: 'Download images or documents in bulk, convert to WebP, and package ZIP',
						action: 'Download and optimize bulk media files',
					},
					{
						name: 'Dataset & CSV/Excel Deduplicator',
						value: 'csvDedupe',
						description: 'Merge and deduplicate CSV/JSON/Excel rows preserving leading-zero SKUs',
						action: 'Deduplicate CSV or dataset rows and export XLSX',
					},
					{
						name: 'PDF Table Extractor & Change Diff',
						value: 'pdfTables',
						description: 'Extract PDF tables (including rotated tables) to JSON, Markdown, and diffs',
						action: 'Extract PDF tables and compute row diffs',
					},
				],
				default: 'bulkMedia',
			},

			// --- Bulk Media parameters ---
			{
				displayName: 'URLs (One Per Line)',
				name: 'bulkUrlsText',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { operation: ['bulkMedia'] } },
				description: 'Public http(s) media or webpage URLs to download and process',
			},
			{
				displayName: 'Extract From Webpages',
				name: 'extractFromWebpages',
				type: 'boolean',
				default: true,
				displayOptions: { show: { operation: ['bulkMedia'] } },
				description: 'Whether to extract linked images/documents if a URL points to an HTML page',
			},
			{
				displayName: 'Max Files',
				name: 'maxFiles',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 5000 },
				default: 50,
				displayOptions: { show: { operation: ['bulkMedia'] } },
				description: 'Maximum number of unique assets to download in this run',
			},
			{
				displayName: 'Image Format',
				name: 'imageFormat',
				type: 'options',
				options: [
					{ name: 'AVIF', value: 'avif' },
					{ name: 'JPEG', value: 'jpeg' },
					{ name: 'Original', value: 'original' },
					{ name: 'PNG', value: 'png' },
					{ name: 'WebP', value: 'webp' },
				],
				default: 'webp',
				displayOptions: { show: { operation: ['bulkMedia'] } },
				description: 'Output format for downloaded images when optimization is enabled',
			},
			{
				displayName: 'Max Image Width (Px)',
				name: 'maxWidth',
				type: 'number',
				typeOptions: { minValue: 0, maxValue: 8192 },
				default: 1200,
				displayOptions: { show: { operation: ['bulkMedia'] } },
				description: 'Resize images wider than this width in pixels (0 keeps original dimensions)',
			},

			// --- CSV/Excel Dedupe parameters ---
			{
				displayName: 'Input Source',
				name: 'dedupeSourceMode',
				type: 'options',
				options: [
					{ name: 'Inline CSV Text', value: 'csvText' },
					{ name: 'Public File URLs', value: 'sourceUrls' },
				],
				default: 'csvText',
				displayOptions: { show: { operation: ['csvDedupe'] } },
				description: 'Whether to supply CSV text inline or fetch public CSV/JSON files',
			},
			{
				displayName: 'CSV Text',
				name: 'csvText',
				type: 'string',
				typeOptions: { rows: 5 },
				default: '',
				required: true,
				displayOptions: {
					show: { operation: ['csvDedupe'], dedupeSourceMode: ['csvText'] },
				},
				description: 'Raw CSV content including header row (leading zeros like 00105 stay strings)',
			},
			{
				displayName: 'Source URLs (One Per Line)',
				name: 'dedupeSourceUrlsText',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				required: true,
				displayOptions: {
					show: { operation: ['csvDedupe'], dedupeSourceMode: ['sourceUrls'] },
				},
				description: 'Public http(s) links to CSV, JSON, or JSONL files to merge and clean',
			},
			{
				displayName: 'Dedupe Key Columns',
				name: 'dedupeKeysText',
				type: 'string',
				default: 'sku,email,domain',
				displayOptions: { show: { operation: ['csvDedupe'] } },
				description: 'Comma-separated column names used to identify duplicate records',
			},
			{
				displayName: 'Export Format',
				name: 'exportFormat',
				type: 'options',
				options: [
					{ name: 'CSV + Excel (XLSX)', value: 'both' },
					{ name: 'CSV Only', value: 'csv' },
					{ name: 'Dataset Only', value: 'dataset' },
					{ name: 'Excel (XLSX) Only', value: 'xlsx' },
				],
				default: 'both',
				displayOptions: { show: { operation: ['csvDedupe'] } },
				description: 'Output artifact formats written to the Apify Key-Value Store',
			},

			// --- Audio Transcriber parameters ---
			{
				displayName: 'Audio Input Type',
				name: 'audioSourceType',
				type: 'options',
				options: [
					{ name: 'Direct Media URLs', value: 'mediaUrls' },
					{ name: 'Podcast RSS Feed URLs', value: 'rssFeedUrls' },
				],
				default: 'mediaUrls',
				displayOptions: { show: { operation: ['audioTranscribe'] } },
				description: 'Whether input lines are direct audio/video URLs or Podcast RSS feeds',
			},
			{
				displayName: 'Audio or RSS URLs (One Per Line)',
				name: 'audioUrlsText',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { operation: ['audioTranscribe'] } },
				description: 'Public MP3/MP4/WAV URLs, Drive/Dropbox links, or Podcast RSS feed URLs',
			},
			{
				displayName: 'Whisper Model Size',
				name: 'modelSize',
				type: 'options',
				options: [
					{ name: 'Base', value: 'base' },
					{ name: 'Small', value: 'small' },
					{ name: 'Tiny (Fastest)', value: 'tiny' },
				],
				default: 'tiny',
				displayOptions: { show: { operation: ['audioTranscribe'] } },
				description: 'Pre-baked INT8 Whisper model size used inside the Apify container',
			},
			{
				displayName: 'Include RAG Chunks',
				name: 'audioIncludeRagChunks',
				type: 'boolean',
				default: true,
				displayOptions: { show: { operation: ['audioTranscribe'] } },
				description: 'Whether to include token-bounded RAG chunks alongside transcript, SRT, and VTT',
			},

			// --- PDF Tables & Watch parameters ---
			{
				displayName: 'PDF URLs (One Per Line)',
				name: 'pdfUrlsText',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { operation: ['pdfTables'] } },
				description: 'Public http(s) URLs to PDF reports or filings to extract tables from',
			},
			{
				displayName: 'Table Strategy',
				name: 'tableStrategy',
				type: 'options',
				options: [
					{ name: 'Auto (Recommended)', value: 'auto' },
					{ name: 'Lines (Bordered Grids)', value: 'lines' },
					{ name: 'Text (Whitespace Columns)', value: 'text' },
				],
				default: 'auto',
				displayOptions: { show: { operation: ['pdfTables'] } },
				description: 'Extraction strategy applied per page including rotated tables',
			},
			{
				displayName: 'Row Key Columns',
				name: 'rowKeyColumnsText',
				type: 'string',
				default: '',
				displayOptions: { show: { operation: ['pdfTables'] } },
				description: 'Optional comma-separated column names for deterministic diffing across periods',
			},
			{
				displayName: 'Ignore Numeric Footnote Markers in Diff',
				name: 'ignoreNumericFootnoteMarkersInDiff',
				type: 'boolean',
				default: false,
				displayOptions: { show: { operation: ['pdfTables'] } },
				description: 'Whether to ignore trailing footnote numbers like (1) or superscript 2 when comparing cells',
			},

			// --- Shared Watch Mode & Spend Cap ---
			{
				displayName: 'Watch Mode (Skip Already-Seen Items)',
				name: 'watchMode',
				type: 'boolean',
				default: false,
				displayOptions: { show: { operation: ['audioTranscribe', 'bulkMedia', 'pdfTables'] } },
				description: 'Whether to persist state and skip previously processed items across runs',
			},
			{
				displayName: 'Watch Namespace',
				name: 'watchNamespace',
				type: 'string',
				default: 'default',
				displayOptions: {
					show: {
						operation: ['audioTranscribe', 'bulkMedia', 'pdfTables'],
						watchMode: [true],
					},
				},
				description: 'Isolated namespace key used to track processed items without collisions',
			},
			{
				displayName: 'Max Total Charge (USD)',
				name: 'maxTotalChargeUsd',
				type: 'number',
				typeOptions: { minValue: 0.005, maxValue: 50, numberPrecision: 3 },
				default: 0.25,
				description: 'Hard per-run Apify billing cap enforced server-side for safety',
			},
		],
	};

	/**
	 * Executes the selected StructMint Actor for each input item and outputs dataset + artifact links.
	 *
	 * @param {IExecuteFunctions} this - Active n8n execution context.
	 * @returns {Promise<INodeExecutionData[][]>} Normalized execution results for downstream nodes.
	 */
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			try {
				const operation = this.getNodeParameter('operation', itemIndex) as StructMintOperation;
				const maxChargeRaw = this.getNodeParameter('maxTotalChargeUsd', itemIndex, 0.25) as number;
				const maxTotalChargeUsd = validateMaxTotalChargeUsd(maxChargeRaw);

				let rawParams: Record<string, unknown>;
				if (operation === 'bulkMedia') {
					rawParams = {
						urlsText: this.getNodeParameter('bulkUrlsText', itemIndex) as string,
						extractFromWebpages: this.getNodeParameter('extractFromWebpages', itemIndex, true) as boolean,
						maxFiles: this.getNodeParameter('maxFiles', itemIndex, 50) as number,
						imageFormat: this.getNodeParameter('imageFormat', itemIndex, 'webp') as string,
						maxWidth: this.getNodeParameter('maxWidth', itemIndex, 1200) as number,
						watchMode: this.getNodeParameter('watchMode', itemIndex, false) as boolean,
						watchNamespace: this.getNodeParameter('watchNamespace', itemIndex, 'default-media-watch') as string,
					};
				} else if (operation === 'csvDedupe') {
					const sourceMode = this.getNodeParameter('dedupeSourceMode', itemIndex, 'csvText') as 'csvText' | 'sourceUrls';
					rawParams = {
						sourceMode,
						csvText: sourceMode === 'csvText' ? (this.getNodeParameter('csvText', itemIndex, '') as string) : undefined,
						sourceUrlsText:
							sourceMode === 'sourceUrls'
								? (this.getNodeParameter('dedupeSourceUrlsText', itemIndex, '') as string)
								: undefined,
						dedupeKeysText: this.getNodeParameter('dedupeKeysText', itemIndex, '') as string,
						exportFormat: this.getNodeParameter('exportFormat', itemIndex, 'both') as string,
					};
				} else if (operation === 'audioTranscribe') {
					rawParams = {
						sourceType: this.getNodeParameter('audioSourceType', itemIndex, 'mediaUrls') as string,
						urlsText: this.getNodeParameter('audioUrlsText', itemIndex) as string,
						modelSize: this.getNodeParameter('modelSize', itemIndex, 'tiny') as string,
						includeRagChunks: this.getNodeParameter('audioIncludeRagChunks', itemIndex, true) as boolean,
						watchMode: this.getNodeParameter('watchMode', itemIndex, false) as boolean,
						watchNamespace: this.getNodeParameter('watchNamespace', itemIndex, 'default-audio-watch') as string,
					};
				} else {
					rawParams = {
						pdfUrlsText: this.getNodeParameter('pdfUrlsText', itemIndex) as string,
						tableStrategy: this.getNodeParameter('tableStrategy', itemIndex, 'auto') as string,
						rowKeyColumnsText: this.getNodeParameter('rowKeyColumnsText', itemIndex, '') as string,
						ignoreNumericFootnoteMarkersInDiff: this.getNodeParameter(
							'ignoreNumericFootnoteMarkersInDiff',
							itemIndex,
							false,
						) as boolean,
						watchMode: this.getNodeParameter('watchMode', itemIndex, false) as boolean,
						watchNamespace: this.getNodeParameter('watchNamespace', itemIndex, 'default-pdf-watch') as string,
					};
				}

				const { actorSlug, payload } = buildActorPayload(operation, rawParams as never);

				const runResponse = (await this.helpers.httpRequestWithAuthentication.call(this, 'structMintApifyApi', {
					method: 'POST',
					url: `https://api.apify.com/v2/acts/${encodeURIComponent(actorSlug)}/runs`,
					qs: {
						waitForFinish: 120,
						maxTotalChargeUsd,
					},
					body: payload,
					json: true,
				})) as { data?: ApifyRunMetadata } | ApifyRunMetadata;

				const run = ('data' in runResponse && runResponse.data ? runResponse.data : runResponse) as ApifyRunMetadata;
				if (!run?.id) {
					throw new Error(`Unexpected Apify API response when starting ${actorSlug}.`);
				}

				let datasetItems: unknown[] = [];
				if (run.defaultDatasetId) {
					const itemsResponse = await this.helpers.httpRequestWithAuthentication.call(this, 'structMintApifyApi', {
						method: 'GET',
						url: `https://api.apify.com/v2/datasets/${encodeURIComponent(run.defaultDatasetId)}/items`,
						qs: {
							clean: true,
							format: 'json',
							limit: 1000,
						},
						json: true,
					});
					if (Array.isArray(itemsResponse)) {
						datasetItems = itemsResponse;
					}
				}

				returnData.push({
					json: formatRunResponse(operation, run, datasetItems),
					pairedItem: { item: itemIndex },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: error instanceof Error ? error.message : String(error),
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}
				throw new NodeOperationError(this.getNode(), error instanceof Error ? error : new Error(String(error)), {
					itemIndex,
				});
			}
		}

		return [returnData];
	}
}
