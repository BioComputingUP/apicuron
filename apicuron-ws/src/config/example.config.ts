const { resolve } = require('path');
export default () => ({
	environment: 'local', // The name of the environment displayed on the logs on startup
	db_host: process.env.DATABASE_HOST || 'moros', // the hostname of the mongodb instance to use
	database: process.env.DATABASE || 'apicuron_test', // the name of the database on mongodb
	db_port: parseInt(process.env.DB_PORT ?? '27017'), // the port that the database uses
	ORCID_REDIRECT: 'https://apicuron.org/api/auth/orcid/redirect', // The assigned Redirect URL for ORCID
	ORCID_CLIENT_ID: 'APP-MYAPPCLIENTID', // the client ID registered on
	ORCID_CLIENT_SECRET: 'YOUR-ORCID-CLIENT-SECRET', // the secret used when communicating with ORCID
	ORCID_AUTH_URL: 'https://sandbox.orcid.org/oauth/authorize', // The ORCID authentication URL
	ORCID_TOKEN_URL: 'https://sandbox.orcid.org/oauth/token', // The ORCID Token url
	JWT_SECRET: 'secret', // The key to used to verify JWT issued tokens
	PORT: 3000, // The port on which the API is served
	HOST: '0.0.0.0', // Host that the API is served on
	ORCID_API_URL: 'https://pub.sandbox.orcid.org/v3.0/', // THE Url of the ORCID API used (in this case the sandbox API)
	JWT_HEADER: 'authorization', // The header of the Authorization token required for jwt authentication
	JWT_PREFIX: 'bearer', // The prefix of the auth token
	PUBLIC_FILES_URL_PATH: '/public', // The URL under which public files are served
	PUBLIC_FILES_PATH: resolve(__dirname, '../../public'), // __dirname resolves to current file directory (the path of the public files)
	PRIVATE_FILES_PATH: resolve(__dirname, '../../private'), // path of the private files not publicly served
	FRONTEND_HOST: 'http://localhost:4200/', // The host of the frontend using this
	API_DOCS_PREFIX: '',
	RELEASE: '2.0.0',
	GITHUB_TOKEN: process.env.GITHUB_TOKEN,
	GITHUB_OAUTH_CLIENT_ID: process.env.GITHUB_OAUTH_CLIENT_ID, // GitHub OAuth App for linking GitHub accounts
	GITHUB_OAUTH_CLIENT_SECRET: process.env.GITHUB_OAUTH_CLIENT_SECRET,
	GITHUB_OAUTH_REDIRECT_URI: process.env.GITHUB_OAUTH_REDIRECT_URI, // <frontend>/link-github/callback
});
