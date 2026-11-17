import js from '@eslint/js';
import next from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/**
 * Package boundaries from docs/engineering/conventions.md, enforced as import bans.
 *   apps -> forms -> ui -> core;  apps -> db -> core;  apps -> connectors (server only) -> core
 */
const ban = (group, message) => ({ group, message });
const REACT = ban(['react', 'react-dom', 'react/*', 'react-dom/*', 'next', 'next/*'], 'No React or Next here.');
const CLOUD = ban(['@supabase/*', '@aws-sdk/*'], 'No cloud SDK here.');
const pkg = (...names) => ban(names.flatMap((n) => [`@hakemli/${n}`, `@hakemli/${n}/*`]), 'This import points the wrong way.');

const NODE = ban(
  ['node:*', 'fs', 'fs/*', 'path', 'crypto', 'zlib', 'os', 'child_process', 'http', 'https', 'net', 'stream', 'buffer'],
  'core is pure: no Node built-ins outside core/src/node.',
);

const boundaries = (files, ...patterns) => ({
  files,
  ignores: ['**/__tests__/**'],
  rules: { 'no-restricted-imports': ['error', { patterns }] },
});

/** core takes time and randomness as arguments and never reaches for the environment. */
const PURE = {
  'no-restricted-globals': [
    'error',
    ...['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest', 'process', 'Buffer'].map(
      (name) => ({ name, message: 'core is pure: pass it in as an argument.' }),
    ),
  ],
  'no-restricted-properties': [
    'error',
    { object: 'Date', property: 'now', message: 'core is pure: take `now` as an argument.' },
    { object: 'Math', property: 'random', message: 'core is pure: take a seed or a hash as an argument.' },
  ],
  'no-restricted-syntax': [
    'error',
    { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'core is pure: take `now` as an argument.' },
  ],
};

/**
 * UI text comes from a message catalog, never from the source (docs/engineering/conventions.md, "Text and i18n").
 * This catches the usual ways a sentence slips in: text between tags and the attributes a person reads or hears.
 * It cannot see a string built elsewhere and passed down, so it is a net, not a proof.
 */
const WORD = '/\\p{L}{2}/u';
const READ_ALOUD = '/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|title|alt|label)$/';
// A value written in place: `x="..."`, `x={'...'}` or a template literal.
const written = (attribute) => [
  `${attribute} > Literal[value=${WORD}]`,
  `${attribute} > JSXExpressionContainer > :matches(Literal[value=${WORD}], TemplateLiteral)`,
];
const UI_TEXT = 'UI text belongs in a message catalog.';
const NO_UI_TEXT = {
  'no-restricted-syntax': [
    'error',
    { selector: `JSXText[value=${WORD}]`, message: UI_TEXT },
    { selector: `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > :matches(Literal[value=${WORD}], TemplateLiteral)`, message: UI_TEXT },
    ...written(`JSXAttribute[name.name=${READ_ALOUD}]`).map((selector) => ({ selector, message: UI_TEXT })),
    // next/image has a `placeholder` prop of its own ("blur"), which is a setting, not a sentence.
    ...written(`JSXOpeningElement:not([name.name='Image']) > JSXAttribute[name.name='placeholder']`).map((selector) => ({ selector, message: UI_TEXT })),
  ],
};

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/.next/**', '**/dist/**', '**/next-env.d.ts', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.mjs', '**/*.config.ts'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
  },
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  ...['web', 'share'].map((app) => ({
    files: [`apps/${app}/**/*.{ts,tsx}`],
    plugins: { '@next/next': next },
    settings: { next: { rootDir: `apps/${app}` } },
    rules: { ...next.configs.recommended.rules, ...next.configs['core-web-vitals'].rules },
  })),
  {
    // The UI kit page is a development tool in English, not product UI (apps/web/app/dev/ui/page.tsx).
    files: ['apps/**/*.tsx', 'packages/ui/src/**/*.tsx', 'packages/forms/src/**/*.tsx'],
    ignores: ['**/__tests__/**', 'apps/web/app/dev/**'],
    rules: NO_UI_TEXT,
  },
  {
    // Everything in core except its Node-only entry point (vault, tokens).
    files: ['packages/core/src/**'],
    ignores: ['**/__tests__/**', 'packages/core/src/node/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [REACT, CLOUD, NODE, pkg('ui', 'forms', 'db', 'connectors')] }], ...PURE },
  },
  boundaries(['packages/core/src/node/**'], REACT, CLOUD, pkg('ui', 'forms', 'db', 'connectors')),
  boundaries(['packages/ui/src/**'], CLOUD, pkg('forms', 'db', 'connectors')),
  boundaries(['packages/forms/src/**'], CLOUD, pkg('db', 'connectors')),
  boundaries(['packages/db/src/**'], REACT, pkg('ui', 'forms', 'connectors')),
  boundaries(['packages/connectors/src/**'], REACT, pkg('ui', 'forms', 'db')),
  // Tools read files a person exported and write documents: no UI, no cloud SDK, no way into an old system.
  boundaries(['tools/*/src/**'], REACT, CLOUD, pkg('ui', 'forms', 'db', 'connectors')),
  // The command line calls our own API with an organization key (D-044) through db's typed wrappers; still no cloud SDK.
  boundaries(['tools/cli/src/**'], REACT, CLOUD, pkg('ui', 'forms', 'connectors')),
);
