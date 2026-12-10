import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';

export type StructMintOperation =
	| 'audioTranscribe'
	| 'bulkMedia'
	| 'csvDedupe'
	| 'pdfTables';

export interface ApifyRunMetadata {
	id: string;
	actId?: string;
	status: string;
	defaultDatasetId?: string;
	defaultKeyValueStoreId?: string;
	usageTotalUsd?: number;
}

type ApifyRequest = (options: IHttpRequestOptions) => Promise<unknown>;
type OutputState = 'COMPLETE' | 'PENDING' | 'FAILED' | 'STATUS_UNAVAILABLE' | 'RESULT_UNAVAILABLE';
type DedupeDatasetCoverage = {
	status: 'READY' | 'INCOMPLETE' | 'COUNT_MISMATCH' | 'EMPTY' | 'UNVERIFIED';
	expectedRows: number | null;
	datasetRows: number | null;
	sourceDatasetId: string | null;
};

const DEDUPE_DATASET_ACTIONS = {
	READY: null,
	INCOMPLETE: 'The Dataset contains fewer rows than the Catalog export. Use the available file export from this run before forwarding any rows.',
	COUNT_MISMATCH: 'The Dataset contains more rows than the Catalog export. Inspect the existing run and use its available file export.',
	EMPTY: 'The Catalog Dataset is empty. Review the existing run and its input before forwarding rows.',
	UNVERIFIED: 'Use Read Existing Run with this runId to check Catalog Dataset coverage again, or open the existing run for the file export.',
} as const satisfies Record<DedupeDatasetCoverage['status'], string | null>;

const ACTIVE_STATUSES = new Set(['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING']);
const FAILED_STATUSES = new Set(['FAILED', 'TIMED-OUT', 'ABORTED']);

export interface BulkMediaInputOptions {
	urlsText: string;
	extractFromWebpages?: boolean;
	maxFiles?: number;
	optimizeImages?: boolean;
	imageFormat?: 'webp' | 'avif' | 'jpeg' | 'png' | 'original';
	maxWidth?: number;
	createZipArchive?: boolean;
	deduplicateByHash?: boolean;
	watchMode?: boolean;
	watchNamespace?: string;
}

export interface CsvDedupeInputOptions {
	sourceMode: 'csvText' | 'sourceUrls';
	csvText?: string;
	sourceUrlsText?: string;
	dedupeKeysText?: string;
	mode?: 'auto' | 'generic' | 'lead';
	exportFormat?: 'both' | 'csv' | 'xlsx' | 'dataset';
	flattenNested?: boolean;
	removeEmptyFields?: boolean;
}

export interface AudioTranscribeInputOptions {
	sourceType: 'mediaUrls' | 'rssFeedUrls';
	urlsText: string;
	modelSize?: 'tiny' | 'base' | 'small';
	includeSrt?: boolean;
	includeVtt?: boolean;
	includeMarkdown?: boolean;
	includeRagChunks?: boolean;
	saveFilesToKvs?: boolean;
	watchMode?: boolean;
	watchNamespace?: string;
}

export interface PdfTablesInputOptions {
	pdfUrlsText: string;
	tableStrategy?: 'auto' | 'lines' | 'text';
	includeMarkdown?: boolean;
	includeRagChunks?: boolean;
	watchMode?: boolean;
	watchNamespace?: string;
	rowKeyColumnsText?: string;
	storeCellValuesForDiff?: boolean;
	ignoreNumericFootnoteMarkersInDiff?: boolean;
}

export const ACTOR_BY_OPERATION: Record<StructMintOperation, string> = {
	audioTranscribe: 'structmint~audio-podcast-transcriber',
	bulkMedia: 'structmint~bulk-file-media-downloader',
	csvDedupe: 'structmint~dataset-lead-dedupe-normalizer',
	pdfTables: 'structmint~pdf-structured-tables-watch',
};

const OPERATION_BY_ACTOR_ID: ReadonlyMap<string, StructMintOperation> = new Map([
	['Dc3moxoOnHkdwRRAI', 'audioTranscribe'],
	['szxBZWVjoOwVr1MXL', 'bulkMedia'],
	['iWnUQnzjymvDBjVAV', 'csvDedupe'],
	['DCkQiVeERzDAvz1VC', 'pdfTables'],
]);

/**
 * Splits multiline or comma-separated user inputs into a clean array of non-empty strings.
 *
 * @param {string | undefined} raw - Raw newline or comma delimited string input.
 * @returns {string[]} Trimmed non-empty entries.
 */
export function parseDelimitedList(raw: string | undefined): string[] {
	if (!raw) return [];
	return raw
		.split(/[\r\n,]+/)
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

/**
 * Splits multiline URL lists while preserving commas inside URLs.
 *
 * @param {string | undefined} raw - Raw newline delimited URLs.
 * @returns {string[]} Valid trimmed non-empty URL strings.
 */
export function parseLineUrls(raw: string | undefined): string[] {
	if (!raw) return [];
	const urls = raw
		.split(/[\r\n]+/)
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	for (const url of urls) {
		if (!/^https?:\/\//i.test(url)) {
			throw new Error(`Invalid URL "${url}". Every URL must start with http:// or https://.`);
		}
	}
	return urls;
}

/**
 * Validates and builds the Apify run payload for the selected StructMint operation.
 *
 * @param {StructMintOperation} operation - Operation identifier.
 * @param {Record<string, unknown>} rawParams - Operation-specific parameters.
 * @returns {{ actorSlug: string; payload: Record<string, unknown> }} Actor slug and sanitized input payload.
 */
export function buildActorPayload(
	operation: StructMintOperation,
	rawParams: BulkMediaInputOptions | CsvDedupeInputOptions | AudioTranscribeInputOptions | PdfTablesInputOptions,
): { actorSlug: string; payload: Record<string, unknown> } {
	const actorSlug = ACTOR_BY_OPERATION[operation];
	if (!actorSlug) {
		throw new Error(`Unsupported StructMint operation: "${String(operation)}".`);
	}

	switch (operation) {
		case 'bulkMedia': {
			const params = rawParams as BulkMediaInputOptions;
			const urls = parseLineUrls(params.urlsText);
			if (urls.length === 0) {
				throw new Error('Provide at least one public http(s) URL in URLs.');
			}
			const payload: Record<string, unknown> = {
				urlsText: urls.join('\n'),
				extractFromWebpages: params.extractFromWebpages ?? true,
				maxFiles: params.maxFiles ?? 50,
				optimizeImages: params.optimizeImages ?? true,
				imageFormat: params.imageFormat ?? 'webp',
				createZipArchive: params.createZipArchive ?? true,
				deduplicateByHash: params.deduplicateByHash ?? true,
				storeInKvs: true,
			};
			if (typeof params.maxWidth === 'number' && params.maxWidth > 0) {
				payload.maxWidth = params.maxWidth;
			}
			if (params.watchMode) {
				payload.watchMode = true;
				payload.onlyNew = true;
				payload.watchNamespace = params.watchNamespace?.trim() || 'default-media-watch';
			}
			return { actorSlug, payload };
		}

		case 'csvDedupe': {
			const params = rawParams as CsvDedupeInputOptions;
			const payload: Record<string, unknown> = {
				mode: params.mode ?? 'auto',
				exportFormat: params.exportFormat ?? 'both',
				flattenNested: params.flattenNested ?? false,
				removeEmptyFields: params.removeEmptyFields ?? false,
			};
			if (params.sourceMode === 'sourceUrls') {
				const sourceUrls = parseLineUrls(params.sourceUrlsText);
				if (sourceUrls.length === 0) {
					throw new Error('Provide at least one public http(s) CSV/JSON URL in Source URLs.');
				}
				payload.sourceUrls = sourceUrls;
			} else {
				const csvText = params.csvText?.trim() ?? '';
				if (!csvText) {
					throw new Error('Provide raw CSV content in CSV Text.');
				}
				payload.csvText = csvText;
			}
			const keys = parseDelimitedList(params.dedupeKeysText);
			if (keys.length > 0) {
				payload.dedupeKeys = keys;
			}
			return { actorSlug, payload };
		}

		case 'audioTranscribe': {
			const params = rawParams as AudioTranscribeInputOptions;
			const urls = parseLineUrls(params.urlsText);
			if (urls.length === 0) {
				throw new Error('Provide at least one public audio or podcast RSS URL.');
			}
			const payload: Record<string, unknown> = {
				modelSize: params.modelSize ?? 'tiny',
				includeSrt: params.includeSrt ?? true,
				includeVtt: params.includeVtt ?? true,
				includeMarkdown: params.includeMarkdown ?? true,
				includeRagChunks: params.includeRagChunks ?? true,
				saveFilesToKvs: params.saveFilesToKvs ?? true,
			};
			if (params.sourceType === 'rssFeedUrls') {
				payload.rssFeedUrls = urls;
			} else {
				payload.mediaUrls = urls;
			}
			if (params.watchMode) {
				payload.watchMode = true;
				payload.onlyNew = true;
				payload.watchNamespace = params.watchNamespace?.trim() || 'default-audio-watch';
			}
			return { actorSlug, payload };
		}

		case 'pdfTables': {
			const params = rawParams as PdfTablesInputOptions;
			const pdfUrls = parseLineUrls(params.pdfUrlsText);
			if (pdfUrls.length === 0) {
				throw new Error('Provide at least one public PDF URL.');
			}
			const payload: Record<string, unknown> = {
				pdfUrls,
				tableStrategy: params.tableStrategy ?? 'auto',
				includeMarkdown: params.includeMarkdown ?? true,
				includeRagChunks: params.includeRagChunks ?? true,
				ignoreNumericFootnoteMarkersInDiff: params.ignoreNumericFootnoteMarkersInDiff ?? false,
			};
			const rowKeyColumns = parseDelimitedList(params.rowKeyColumnsText);
			if (rowKeyColumns.length > 0) {
				payload.rowKeyColumns = rowKeyColumns;
			}
			if (params.watchMode) {
				payload.watchMode = true;
				payload.onlyChanged = true;
				payload.watchNamespace = params.watchNamespace?.trim() || 'default-pdf-watch';
				payload.storeCellValuesForDiff = params.storeCellValuesForDiff ?? false;
			}
			return { actorSlug, payload };
		}
	}
}

/**
 * Validates the user-configured Apify per-run spend ceiling.
 *
 * @param {number} maxTotalChargeUsd - Maximum USD amount allowed per run.
 * @returns {number} Sanitized spend limit.
 * @throws {Error} If the amount is invalid or rounds down to zero.
 */
export function validateMaxTotalChargeUsd(maxTotalChargeUsd: number): number {
	const rounded = Number(maxTotalChargeUsd.toFixed(4));
	if (!Number.isFinite(rounded) || rounded <= 0) {
		throw new Error('Max Total Charge (USD) must be greater than 0 (for example, 0.25).');
	}
	return rounded;
}

/**
 * Reads an Apify run from a REST envelope or a raw run object.
 * @param response - JSON response from the Apify run endpoint.
 * @returns The run metadata when the response includes a run ID.
 */
function readRun(response: unknown): ApifyRunMetadata | undefined {
	if (!response || typeof response !== 'object') return;
	const value = 'data' in response ? response.data : response;
	if (!value || typeof value !== 'object' || !('id' in value)) return;
	if (typeof value.id !== 'string' || !value.id.trim()) return;
	const run = value as Partial<ApifyRunMetadata>;
	return { ...run, id: value.id, status: typeof run.status === 'string' ? run.status : 'UNKNOWN' };
}

/**
 * Starts one Actor run, waits briefly by ID, and reads the finished Dataset.
 * @param operation - StructMint operation to execute.
 * @param input - Actor slug and payload built from node parameters.
 * @param maxTotalChargeUsd - Validated per-run spending cap.
 * @param request - Authenticated n8n HTTP transport.
 * @returns Run receipt and available result preview.
 * @throws {Error} If no run ID is available to track the submission.
 */
export async function runActor(
	operation: StructMintOperation,
	input: ReturnType<typeof buildActorPayload>,
	maxTotalChargeUsd: number,
	request: ApifyRequest,
): Promise<IDataObject> {
	const actorPath = encodeURIComponent(input.actorSlug);
	const checkRuns = `Check https://console.apify.com/actors/${actorPath}/runs before running this node again.`;
	let run: ApifyRunMetadata | undefined;
	try {
		run = readRun(await request({
			method: 'POST',
			url: `https://api.apify.com/v2/acts/${actorPath}/runs`,
			qs: { waitForFinish: 0, maxTotalChargeUsd },
			body: input.payload,
			json: true,
			timeout: 10000,
		}));
	} catch {
		throw new Error(`Apify did not confirm the start of ${input.actorSlug}. ${checkRuns}`);
	}
	if (!run) throw new Error(`Apify did not return a run ID for ${input.actorSlug}. ${checkRuns}`);

	if (ACTIVE_STATUSES.has(run.status) || run.status === 'UNKNOWN') {
		const runId = encodeURIComponent(run.id);
		try {
			const updated = readRun(await request({
				method: 'GET',
				url: `https://api.apify.com/v2/actor-runs/${runId}`,
				qs: { waitForFinish: 25 },
				json: true,
				timeout: 30000,
			}));
			if (updated?.id !== run.id) {
				return formatRunResponse(operation, run, 'STATUS_UNAVAILABLE');
			}
			run = { ...run, ...updated };
		} catch {
			return formatRunResponse(operation, run, 'STATUS_UNAVAILABLE');
		}
	}

	return readRunResult(operation, run, request);
}

/**
 * Reads an existing StructMint run with the caller's Apify credential.
 * @param existingRunId Apify run ID copied from the previous receipt or Console.
 * @param request Authenticated n8n HTTP transport.
 * @returns Status, result preview, and artifact links for the same run.
 * @throws {Error} If the ID, run response, access, or Actor identity cannot be verified.
 */
export async function readExistingRun(existingRunId: unknown, request: ApifyRequest): Promise<IDataObject> {
	const runId = typeof existingRunId === 'string' ? existingRunId.trim() : '';
	if (!/^[A-Za-z0-9]{1,64}$/.test(runId)) throw new Error('Enter the existing Apify Run ID from the receipt.');
	const runUrl = `https://console.apify.com/view/runs/${runId}`;
	let run: ApifyRunMetadata | undefined;
	try {
		run = readRun(await request({
			method: 'GET',
			url: `https://api.apify.com/v2/actor-runs/${runId}`,
			json: true,
			timeout: 10000,
		}));
	} catch {
		throw new Error(`Could not read ${runUrl}. Check access with the same Apify account before starting a new run.`);
	}
	if (run?.id !== runId) throw new Error(`Apify did not return the expected run. Check ${runUrl}.`);
	const operation = run.actId ? OPERATION_BY_ACTOR_ID.get(run.actId) : undefined;
	if (!operation) throw new Error(`Use a run from one of the four StructMint Actors supported by this node. Check ${runUrl}.`);
	return readRunResult(operation, run, request);
}

/**
 * Formats the existing run and reads its Dataset only after it finishes successfully.
 * @param operation StructMint operation associated with the run's Actor.
 * @param run Verified Apify run metadata.
 * @param request Authenticated n8n HTTP transport.
 * @returns Normalized receipt and up to 1,000 Dataset rows.
 */
async function readRunResult(operation: StructMintOperation, run: ApifyRunMetadata, request: ApifyRequest): Promise<IDataObject> {
	if (ACTIVE_STATUSES.has(run.status)) return formatRunResponse(operation, run, 'PENDING');
	if (FAILED_STATUSES.has(run.status)) return formatRunResponse(operation, run, 'FAILED');
	if (run.status !== 'SUCCEEDED') return formatRunResponse(operation, run, 'STATUS_UNAVAILABLE');

	const coveragePromise = operation === 'csvDedupe' ? readDedupeDatasetCoverage(run, request) : undefined;
	let items: unknown;
	if (run.defaultDatasetId) {
		try {
			items = await request({
				method: 'GET',
				url: `https://api.apify.com/v2/datasets/${encodeURIComponent(run.defaultDatasetId)}/items`,
				qs: { clean: true, format: 'json', limit: 1000 },
				json: true,
				timeout: 10000,
			});
		} catch {
			// The receipt, Catalog coverage check, and file links can still be returned.
		}
	}
	const coverage = await coveragePromise;
	return Array.isArray(items)
		? formatRunResponse(operation, run, 'COMPLETE', items, coverage)
		: formatRunResponse(operation, run, 'RESULT_UNAVAILABLE', [], coverage);
}

/**
 * Confirms that the Dataset contains the entire nonempty Catalog result.
 * @param run Successful Catalog run reported by Apify.
 * @param request Authenticated n8n HTTP transport.
 * @returns Verified counts and a reusable Dataset ID when ready, or an unverified receipt on read errors.
 */
async function readDedupeDatasetCoverage(run: ApifyRunMetadata, request: ApifyRequest): Promise<DedupeDatasetCoverage> {
	const unverified: DedupeDatasetCoverage = {
		status: 'UNVERIFIED', expectedRows: null, datasetRows: null, sourceDatasetId: null,
	};
	if (!run.defaultDatasetId) return unverified;

	const runPath = `https://api.apify.com/v2/actor-runs/${encodeURIComponent(run.id)}`;
	const datasetPath = `https://api.apify.com/v2/datasets/${encodeURIComponent(run.defaultDatasetId)}`;
	const options = { method: 'GET', json: true, timeout: 10000 } as const;
	try {
		const [output, dataset] = await Promise.all([
			request({ ...options, url: `${runPath}/key-value-store/records/OUTPUT` }) as Promise<{
				actorSlug?: string; status?: string; data?: { uniqueCount?: number };
			} | null>,
			request({ ...options, url: datasetPath }) as Promise<{ data?: { id?: string; itemCount?: number } } | null>,
		]);
		const expectedRows = output?.data?.uniqueCount;
		const datasetRows = dataset?.data?.itemCount;
		if (output?.actorSlug !== 'dataset-lead-dedupe-normalizer' || output.status !== 'SUCCEEDED' ||
			dataset?.data?.id !== run.defaultDatasetId || typeof expectedRows !== 'number' || typeof datasetRows !== 'number' ||
			!Number.isSafeInteger(expectedRows) || expectedRows < 0 || !Number.isSafeInteger(datasetRows) || datasetRows < 0) {
			return unverified;
		}
		if (expectedRows > 0 && expectedRows === datasetRows) {
			return { status: 'READY', expectedRows, datasetRows, sourceDatasetId: run.defaultDatasetId };
		}
		const status = datasetRows < expectedRows ? 'INCOMPLETE' : datasetRows > expectedRows ? 'COUNT_MISMATCH' : 'EMPTY';
		return { status, expectedRows, datasetRows, sourceDatasetId: null };
	} catch {
		return unverified;
	}
}

/**
 * Builds direct download URLs for common Key-Value Store artifacts produced by an Actor run.
 *
 * @param {StructMintOperation} operation - StructMint operation executed.
 * @param {string | undefined} keyValueStoreId - Apify Key-Value Store ID for the run.
 * @returns {Record<string, string>} Named artifact download URLs (safe public-store links without secrets).
 */
export function buildArtifactLinks(
	operation: StructMintOperation,
	keyValueStoreId: string | undefined,
): Record<string, string> {
	if (!keyValueStoreId) return {};
	const base = `https://api.apify.com/v2/key-value-stores/${encodeURIComponent(keyValueStoreId)}/records`;
	const links: Record<string, string> = {
		output: `${base}/OUTPUT`,
	};
	if (operation === 'bulkMedia') {
		links.archiveZip = `${base}/ARCHIVE.zip`;
		links.manifestCsv = `${base}/MANIFEST.csv`;
	} else if (operation === 'csvDedupe') {
		links.cleanedCsv = `${base}/OUTPUT.csv`;
		links.cleanedXlsx = `${base}/OUTPUT.xlsx`;
	}
	return links;
}

/**
 * Normalizes Apify run metadata and dataset items into a unified n8n output object.
 *
 * @param {StructMintOperation} operation - StructMint operation executed.
 * @param {ApifyRunMetadata} run - Apify run object returned by the API.
 * @param {OutputState} outputState - Whether the run and its Dataset preview could be confirmed.
 * @param {unknown[]} items - Dataset items fetched from defaultDatasetId.
 * @param {DedupeDatasetCoverage | undefined} datasetCoverage - Coverage of a successful Catalog Dataset.
 * @returns {Record<string, unknown>} Clean JSON payload for downstream n8n nodes.
 */
function formatRunResponse(
	operation: StructMintOperation,
	run: ApifyRunMetadata,
	outputState: OutputState,
	items: unknown[] = [],
	datasetCoverage?: DedupeDatasetCoverage,
): IDataObject {
	const nextActions: Record<Exclude<OutputState, 'COMPLETE'>, string> = {
		PENDING: 'Use Read Existing Run with this runId to check again before submitting another run.',
		FAILED: 'Open the existing run and review its log and charges before retrying.',
		STATUS_UNAVAILABLE: 'Check the existing run in Apify before submitting another run.',
		RESULT_UNAVAILABLE: 'Open the completed run in Apify or read its Dataset again by datasetId.',
	};
	return {
		operation,
		actor: ACTOR_BY_OPERATION[operation],
		runId: run.id,
		status: run.status,
		outputState,
		nextAction: (datasetCoverage && DEDUPE_DATASET_ACTIONS[datasetCoverage.status]) ??
			(outputState === 'COMPLETE' ? null : nextActions[outputState]),
		usageTotalUsd: run.usageTotalUsd ?? null,
		datasetId: run.defaultDatasetId ?? null,
		keyValueStoreId: run.defaultKeyValueStoreId ?? null,
		consoleRunUrl: `https://console.apify.com/view/runs/${encodeURIComponent(run.id)}`,
		artifacts: run.status === 'SUCCEEDED' ? buildArtifactLinks(operation, run.defaultKeyValueStoreId) : {},
		itemCount: items.length,
		items: items as IDataObject[],
		...(datasetCoverage ? { datasetCoverage } : {}),
	};
}
