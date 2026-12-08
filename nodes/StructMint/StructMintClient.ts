import type { IDataObject } from 'n8n-workflow';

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
 */
export function validateMaxTotalChargeUsd(maxTotalChargeUsd: number): number {
	if (!Number.isFinite(maxTotalChargeUsd) || maxTotalChargeUsd <= 0) {
		throw new Error('Max Total Charge (USD) must be greater than 0 (for example, 0.25).');
	}
	return Number(maxTotalChargeUsd.toFixed(4));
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
 * @param {unknown[]} items - Dataset items fetched from defaultDatasetId.
 * @returns {Record<string, unknown>} Clean JSON payload for downstream n8n nodes.
 */
export function formatRunResponse(
	operation: StructMintOperation,
	run: ApifyRunMetadata,
	items: unknown[],
): IDataObject {
	return {
		operation,
		actor: ACTOR_BY_OPERATION[operation],
		runId: run.id,
		status: run.status,
		usageTotalUsd: run.usageTotalUsd ?? null,
		datasetId: run.defaultDatasetId ?? null,
		keyValueStoreId: run.defaultKeyValueStoreId ?? null,
		consoleRunUrl: `https://console.apify.com/view/runs/${encodeURIComponent(run.id)}`,
		artifacts: buildArtifactLinks(operation, run.defaultKeyValueStoreId),
		itemCount: Array.isArray(items) ? items.length : 0,
		items: (Array.isArray(items) ? items : []) as IDataObject[],
	};
}
