module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: 'tsconfig.json',
    tsconfigRootDir : __dirname, 
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint/eslint-plugin'],
  extends: [
    'plugin:@typescript-eslint/recommended',
    'plugin:prettier/recommended',
  ],
  root: true,
  env: {
    node: true,
    jest: true,
  },
  ignorePatterns: ['.eslintrc.js'],
  rules: {
    '@typescript-eslint/interface-name-prefix': 'off',
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
    ],
    "@typescript-eslint/no-unsafe-assignment": "error",
    "@typescript-eslint/no-floating-promises": ["error"]
  },
  // The credit engine is plain TypeScript so it can move out of APICURON as a folder:
  // no framework, database or APICURON imports, and no relative import that leaves the folder.
  overrides: [
    {
      files: ['src/contribution-events/interpretation/*.ts'],
      rules: { 'no-restricted-imports': ['error', { patterns: engineImportBans('../*') }] },
    },
    {
      files: ['src/contribution-events/interpretation/*/*.ts'],
      rules: { 'no-restricted-imports': ['error', { patterns: engineImportBans('../../*') }] },
    },
  ],
};

function engineImportBans(leavesTheFolder) {
  return [
    {
      group: ['@nestjs/*', 'mongoose', 'mongodb', 'class-validator', 'class-transformer', 'src/*', leavesTheFolder],
      message: 'The credit engine (contribution-events/interpretation) must stay free of NestJS, Mongoose and APICURON code.',
    },
  ];
}
