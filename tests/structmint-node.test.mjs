import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkgRoot = path.resolve(import.meta.dirname, '..');

test('package metadata satisfies n8n community node conventions with zero runtime dependencies', () => {
	const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
	assert.equal(pkg.name, 'n8n-nodes-structmint');
	assert.equal(pkg.license, 'MIT');
	assert.ok(pkg.keywords.includes('n8n-community-node-package'));
	assert.equal(pkg.dependencies, undefined);
	assert.ok(pkg.peerDependencies['n8n-workflow']);
	assert.equal(typeof require(path.join(pkgRoot, pkg.main)).StructMint, 'function');
	assert.ok(fs.existsSync(path.join(pkgRoot, pkg.n8n.nodes[0])));
	assert.ok(fs.existsSync(path.join(pkgRoot, pkg.n8n.credentials[0])));
});

test('buildActorPayload constructs schema-accurate payloads across all 4 operations', async () => {
	const client = require(path.join(pkgRoot, 'dist/nodes/StructMint/StructMintClient.js'));

	const bulk = client.buildActorPayload('bulkMedia', {
		urlsText: 'https://example.com/a.jpg\nhttps://example.com/b.png',
		maxFiles: 25,
		imageFormat: 'webp',
		maxWidth: 1200,
		watchMode: true,
		watchNamespace: 'shopify-store-1',
	});
	assert.equal(bulk.actorSlug, 'structmint~bulk-file-media-downloader');
	assert.equal(bulk.payload.urlsText, 'https://example.com/a.jpg\nhttps://example.com/b.png');
	assert.equal(bulk.payload.watchNamespace, 'shopify-store-1');
	assert.equal(bulk.payload.createZipArchive, true);

	const dedupe = client.buildActorPayload('csvDedupe', {
		sourceMode: 'csvText',
		csvText: 'sku,name\n00105,Bolt\n00105,Bolt',
		dedupeKeysText: 'sku',
		exportFormat: 'both',
	});
	assert.equal(dedupe.actorSlug, 'structmint~dataset-lead-dedupe-normalizer');
	assert.deepEqual(dedupe.payload.dedupeKeys, ['sku']);
	assert.equal(dedupe.payload.exportFormat, 'both');

	const audio = client.buildActorPayload('audioTranscribe', {
		sourceType: 'rssFeedUrls',
		urlsText: 'https://feeds.example.com/podcast.xml',
		modelSize: 'tiny',
		includeRagChunks: true,
	});
	assert.equal(audio.actorSlug, 'structmint~audio-podcast-transcriber');
	assert.deepEqual(audio.payload.rssFeedUrls, ['https://feeds.example.com/podcast.xml']);
	assert.equal(audio.payload.mediaUrls, undefined);

	const pdf = client.buildActorPayload('pdfTables', {
		pdfUrlsText: 'https://example.com/q4.pdf\nhttps://example.com/q1.pdf',
		tableStrategy: 'auto',
		rowKeyColumnsText: 'sku,region',
		ignoreNumericFootnoteMarkersInDiff: true,
		watchMode: true,
		watchNamespace: 'fee-diff',
	});
	assert.equal(pdf.actorSlug, 'structmint~pdf-structured-tables-watch');
	assert.deepEqual(pdf.payload.rowKeyColumns, ['sku', 'region']);
	assert.equal(pdf.payload.ignoreNumericFootnoteMarkersInDiff, true);
	assert.equal(pdf.payload.watchNamespace, 'fee-diff');
});

test('StructMintClient rejects invalid URLs and non-positive spend caps', () => {
	const client = require(path.join(pkgRoot, 'dist/nodes/StructMint/StructMintClient.js'));
	assert.throws(() => client.parseLineUrls('ftp://bad.example.com/file.pdf'), /Invalid URL/);
	assert.throws(() => client.validateMaxTotalChargeUsd(0), /greater than 0/);
	assert.throws(() => client.validateMaxTotalChargeUsd(-1), /greater than 0/);
	assert.throws(() => client.validateMaxTotalChargeUsd(0.000001), /greater than 0/);
	assert.equal(client.validateMaxTotalChargeUsd(0.25), 0.25);
});

test('StructMint.node.ts executes cleanly with mocked n8n context and formats artifact links', async () => {
	const { StructMint } = require(path.join(pkgRoot, 'dist/nodes/StructMint/StructMint.node.js'));
	const node = new StructMint();
	assert.equal(node.description.usableAsTool, true);

	const calls = [];
	const mockContext = {
		getInputData: () => [{ json: { trigger: true } }],
		getNodeParameter: (name, _idx, fallback) => {
			const params = {
				operation: 'csvDedupe',
				maxTotalChargeUsd: 0.15,
				dedupeSourceMode: 'csvText',
				csvText: 'sku,name\n00105,Bolt\n00105,Bolt',
				dedupeKeysText: 'sku',
				exportFormat: 'both',
			};
			return name in params ? params[name] : fallback;
		},
		getNode: () => ({ name: 'StructMint' }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (credType, req) => {
				calls.push({ credType, req });
				if (req.method === 'POST') {
					return {
						data: {
							id: 'run_mock_123',
							status: 'SUCCEEDED',
							defaultDatasetId: 'ds_mock_123',
							defaultKeyValueStoreId: 'kvs_mock_123',
							usageTotalUsd: 0.00649,
						},
					};
				}
				if (req.url.endsWith('/records/OUTPUT')) {
					return { actorSlug: 'dataset-lead-dedupe-normalizer', status: 'SUCCEEDED', data: { uniqueCount: 1 } };
				}
				if (req.url.endsWith('/datasets/ds_mock_123')) return { data: { id: 'ds_mock_123', itemCount: 1 } };
				assert.match(req.url, /\/datasets\/ds_mock_123\/items$/);
				return [{ sku: '00105', name: 'Bolt' }];
			},
		},
	};

	const result = await node.execute.call(mockContext);
	assert.equal(calls.length, 4);
	assert.deepEqual(calls.map(({ req }) => req.method), ['POST', 'GET', 'GET', 'GET']);
	assert.equal(calls[0].credType, 'structMintApifyApi');
	assert.equal(calls[0].req.qs.maxTotalChargeUsd, 0.15);
	assert.equal(calls[0].req.qs.waitForFinish, 0);
	assert.equal(result[0][0].json.status, 'SUCCEEDED');
	assert.equal(result[0][0].json.outputState, 'COMPLETE');
	assert.equal(result[0][0].json.itemCount, 1);
	assert.deepEqual(result[0][0].json.datasetCoverage, {
		status: 'READY', expectedRows: 1, datasetRows: 1, sourceDatasetId: 'ds_mock_123',
	});
	assert.equal(result[0][0].json.nextAction, null);
	assert.equal(
		result[0][0].json.artifacts.cleanedXlsx,
		'https://api.apify.com/v2/key-value-stores/kvs_mock_123/records/OUTPUT.xlsx',
	);
});

const { readExistingRun, runActor } = require(path.join(pkgRoot, 'dist/nodes/StructMint/StructMintClient.js'));

test('Read Existing Run retrieves the same Catalog workbook without submitting a launch', async () => {
	const { StructMint } = require(path.join(pkgRoot, 'dist/nodes/StructMint/StructMint.node.js'));
	const runId = '3qfag5BXjRclyGJYJ';
	const requests = [];
	const context = {
		getInputData: () => [{ json: { runId } }],
		getNodeParameter: (parameter) => {
			if (parameter === 'operation') return 'readRun';
			if (parameter === 'existingRunId') return runId;
			throw new Error(`Unexpected launch parameter: ${parameter}`);
		},
		getNode: () => ({ name: 'StructMint' }),
		continueOnFail: () => false,
		helpers: { httpRequestWithAuthentication: async (credential, request) => {
			assert.equal(credential, 'structMintApifyApi');
			requests.push([request.method, request.url]);
			if (requests.length === 1) return { data: {
				id: runId, actId: 'iWnUQnzjymvDBjVAV', status: 'SUCCEEDED',
				defaultDatasetId: 'sampleDataset', defaultKeyValueStoreId: 'sampleStore',
			} };
			if (request.url.endsWith('/records/OUTPUT')) {
				return { actorSlug: 'dataset-lead-dedupe-normalizer', status: 'SUCCEEDED', data: { uniqueCount: 7200 } };
			}
			if (request.url.endsWith('/datasets/sampleDataset')) return { data: { id: 'sampleDataset', itemCount: 1166 } };
			assert.match(request.url, /\/datasets\/sampleDataset\/items$/);
			return [{ sku: '00105' }];
		} },
	};
	const [[result]] = await new StructMint().execute.call(context);
	assert.deepEqual(requests, [
		['GET', `https://api.apify.com/v2/actor-runs/${runId}`],
		['GET', `https://api.apify.com/v2/actor-runs/${runId}/key-value-store/records/OUTPUT`],
		['GET', 'https://api.apify.com/v2/datasets/sampleDataset'],
		['GET', 'https://api.apify.com/v2/datasets/sampleDataset/items'],
	]);
	assert.equal(result.json.operation, 'csvDedupe');
	assert.equal(result.json.runId, runId);
	assert.equal(result.json.artifacts.cleanedXlsx, 'https://api.apify.com/v2/key-value-stores/sampleStore/records/OUTPUT.xlsx');
	assert.equal(result.json.items[0].sku, '00105');
	assert.equal(result.json.datasetId, 'sampleDataset');
	assert.equal(result.json.outputState, 'COMPLETE');
	assert.deepEqual(result.json.datasetCoverage, {
		status: 'INCOMPLETE', expectedRows: 7200, datasetRows: 1166, sourceDatasetId: null,
	});
	assert.match(result.json.nextAction, /available file export/);
});

test('Catalog only returns a reusable Dataset ID when both validated counts match and are nonzero', async (t) => {
	const runId = 'KnownCatalogRun';
	const defaultDatasetId = 'DatasetForCatalogRun';
	const run = { id: runId, actId: 'iWnUQnzjymvDBjVAV', status: 'SUCCEEDED', defaultDatasetId, defaultKeyValueStoreId: 'CatalogStore' };
	const output = { actorSlug: 'dataset-lead-dedupe-normalizer', status: 'SUCCEEDED', data: { uniqueCount: 1100 } };
	for (const fixture of [
		{ name: 'stored rows exceed output count', datasetRows: 1101, status: 'COUNT_MISMATCH' },
		{ name: 'empty output', output: { ...output, data: { uniqueCount: 0 } }, datasetRows: 0, status: 'EMPTY' },
		{ name: 'different Dataset identity', datasetId: 'UnrelatedDataset', status: 'UNVERIFIED' },
		{ name: 'malformed output count', output: { ...output, data: { uniqueCount: '1100' } }, status: 'UNVERIFIED' },
		{ name: 'missing OUTPUT record', output: new Error('404'), status: 'UNVERIFIED' },
		{ name: 'missing Dataset', missingDataset: true, status: 'UNVERIFIED' },
		{ name: 'preview unavailable but coverage verified', previewUnavailable: true, status: 'READY' },
	]) {
		await t.test(fixture.name, async () => {
			const result = await readExistingRun(runId, async ({ method, url }) => {
				assert.equal(method, 'GET');
				if (url.endsWith(`/actor-runs/${runId}`)) {
					return { data: { ...run, defaultDatasetId: fixture.missingDataset ? undefined : defaultDatasetId } };
				}
				assert.ok(!fixture.missingDataset, 'No storage request without a Dataset ID');
				if (url.endsWith('/records/OUTPUT')) {
					if (fixture.output instanceof Error) throw fixture.output;
					return fixture.output ?? output;
				}
				if (url.endsWith(`/datasets/${defaultDatasetId}`)) {
					return { data: { id: fixture.datasetId ?? defaultDatasetId, itemCount: fixture.datasetRows ?? 1100 } };
				}
				assert.match(url, /\/items$/);
				if (fixture.previewUnavailable) throw new Error('timeout');
				return [];
			});
			assert.equal(result.datasetCoverage.status, fixture.status);
			assert.equal(result.datasetCoverage.sourceDatasetId, fixture.status === 'READY' ? defaultDatasetId : null);
			assert.equal(result.outputState, fixture.previewUnavailable || fixture.missingDataset ? 'RESULT_UNAVAILABLE' : 'COMPLETE');
			assert.ok(result.artifacts.cleanedXlsx.endsWith('/CatalogStore/records/OUTPUT.xlsx'));
		});
	}
});

test('reading a pending, unverified or inaccessible run never starts a replacement', async () => {
	const runId = 'knownStructMintRun';
	const run = { id: runId, actId: 'Dc3moxoOnHkdwRRAI', status: 'RUNNING', defaultDatasetId: 'sampleDataset' };
	for (const { reply, expectedError } of [
		{ reply: { data: run } },
		{ reply: { data: { ...run, actId: 'unrelatedActorId' } }, expectedError: /four StructMint Actors/ },
		{ reply: { data: { ...run, id: 'unrelatedRunId' } }, expectedError: /expected run/ },
		{ reply: new Error('Forbidden'), expectedError: /Check access with the same Apify account/ },
	]) {
		const requests = [];
		const result = readExistingRun(` ${runId} `, async (request) => {
			requests.push([request.method, request.url]);
			if (reply instanceof Error) throw reply;
			return reply;
		});
		if (expectedError) {
			await assert.rejects(result, expectedError);
		} else {
			assert.equal((await result).outputState, 'PENDING');
		}
		assert.deepEqual(requests, [['GET', `https://api.apify.com/v2/actor-runs/${runId}`]]);
	}
	await assert.rejects(readExistingRun('https://example.test/other', () => assert.fail('Unexpected request')), /existing Apify Run ID/);
});

const audioInput = {
	actorSlug: 'structmint~audio-podcast-transcriber',
	payload: { mediaUrls: ['https://example.com/podcast.mp3'] },
};
const running = { id: 'run-123', status: 'RUNNING', defaultDatasetId: 'dataset-123' };

test('a long run returns a receipt with no second POST or premature Dataset read', async () => {
	const requests = [];
	const result = await runActor('audioTranscribe', audioInput, 0.35, async (options) => {
		requests.push(options);
		return { data: running };
	});

	assert.deepEqual(requests.map(({ method, url, qs }) => [method, new URL(url).pathname, qs]), [
		['POST', '/v2/acts/structmint~audio-podcast-transcriber/runs', { waitForFinish: 0, maxTotalChargeUsd: 0.35 }],
		['GET', '/v2/actor-runs/run-123', { waitForFinish: 25 }],
	]);
	assert.equal(result.outputState, 'PENDING');
	assert.equal(result.runId, 'run-123');
	assert.equal(result.consoleRunUrl, 'https://console.apify.com/view/runs/run-123');
	assert.deepEqual(result.items, []);
	assert.deepEqual(result.artifacts, {});
});

test('a finished poll reads the same run Dataset and preserves the final charge', async () => {
	const requests = [];
	const responses = [
		{ data: running },
		{ data: { ...running, status: 'SUCCEEDED', usageTotalUsd: 0.12 } },
		[{ text: 'test transcript' }],
	];
	const result = await runActor('audioTranscribe', audioInput, 0.35, async (options) => {
		requests.push(options);
		return responses.shift();
	});

	assert.deepEqual(requests.map(({ method }) => method), ['POST', 'GET', 'GET']);
	assert.match(requests[2].url, /\/datasets\/dataset-123\/items$/);
	assert.equal(requests[2].qs.limit, 1000);
	assert.equal(result.outputState, 'COMPLETE');
	assert.equal(result.itemCount, 1);
	assert.equal(result.usageTotalUsd, 0.12);
	assert.equal(result.datasetCoverage, undefined);
});

test('a status read error or wrong run ID keeps the original run receipt', async (t) => {
	await t.test('status timeout', async () => {
		const result = await runActor('audioTranscribe', audioInput, 0.35, async ({ method }) => {
			if (method === 'POST') return { data: running };
			throw new Error('timeout');
		});
		assert.equal(result.outputState, 'STATUS_UNAVAILABLE');
		assert.equal(result.runId, running.id);
	});
	await t.test('unrelated run', async () => {
		const result = await runActor('audioTranscribe', audioInput, 0.35, async ({ method }) => (
			method === 'POST' ? running : { ...running, id: 'different-run', status: 'SUCCEEDED' }
		));
		assert.equal(result.outputState, 'STATUS_UNAVAILABLE');
		assert.equal(result.runId, running.id);
	});
});

test('confirmed run failures and unavailable results have different receipt states', async () => {
	const calls = [];
	const failed = await runActor('audioTranscribe', audioInput, 0.35, async ({ method }) => {
		calls.push(method);
		return { data: { ...running, status: 'TIMED-OUT' } };
	});
	assert.deepEqual(calls, ['POST']);
	assert.equal(failed.outputState, 'FAILED');
	assert.equal(failed.runId, running.id);

	const unavailable = await runActor('audioTranscribe', audioInput, 0.35, async ({ method }) => {
		if (method === 'POST') return { data: { ...running, status: 'SUCCEEDED' } };
		throw new Error('Dataset unavailable');
	});
	assert.equal(unavailable.outputState, 'RESULT_UNAVAILABLE');
	assert.equal(unavailable.runId, running.id);
	assert.equal(unavailable.datasetId, running.defaultDatasetId);
});

test('an ambiguous submission asks the user to check Runs and does not retry', async () => {
	const methods = [];
	await assert.rejects(runActor('audioTranscribe', audioInput, 0.35, async ({ method }) => {
		methods.push(method);
		throw new Error('connection reset');
	}), /Check https:\/\/console\.apify\.com\/actors\/structmint~audio-podcast-transcriber\/runs/);
	assert.deepEqual(methods, ['POST']);
});
