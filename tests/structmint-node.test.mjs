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
				return [{ sku: '00105', name: 'Bolt' }];
			},
		},
	};

	const result = await node.execute.call(mockContext);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].credType, 'structMintApifyApi');
	assert.equal(calls[0].req.qs.maxTotalChargeUsd, 0.15);
	assert.equal(result[0][0].json.status, 'SUCCEEDED');
	assert.equal(result[0][0].json.itemCount, 1);
	assert.equal(
		result[0][0].json.artifacts.cleanedXlsx,
		'https://api.apify.com/v2/key-value-stores/kvs_mock_123/records/OUTPUT.xlsx',
	);
});
