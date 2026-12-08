import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

/**
 * Credential configuration for authenticating n8n workflows against StructMint Actors on Apify.
 */
export class StructMintApifyApi implements ICredentialType {
	/** Unique n8n credential type identifier. */
	name = 'structMintApifyApi';

	/** Human-readable name displayed in the n8n credential manager. */
	displayName = 'StructMint (Apify API)';

	/** Link to credential acquisition instructions. */
	documentationUrl = 'https://stqnbapxao-source.github.io/structmint-b2b-automation-kit/#apify-samples';

	/** Input fields rendered in n8n credential configuration. */
	properties: INodeProperties[] = [
		{
			displayName: 'Apify API Token',
			name: 'apiToken',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: true,
			description: 'Your personal Apify API token from console.apify.com/settings/integrations (the $5/month free tier covers hundreds of runs).',
		},
	];

	/** Header authentication applied automatically by n8n httpRequestWithAuthentication. */
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiToken}}',
			},
		},
	};

	/** Safe read-only verification request used by n8n "Test Credential". */
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.apify.com',
			url: '/v2/users/me',
			method: 'GET',
		},
	};
}
