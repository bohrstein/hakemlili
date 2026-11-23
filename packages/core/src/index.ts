/**
 * @hakemli/core: pure, tested logic shared by every app and package.
 * No React, no Next, no network, no file system (docs/engineering/conventions.md).
 * Node-only code (vault, tokens) lives in `@hakemli/core/node`.
 */

/** The product's name. Every surface reads it from here, so a rename is one line. */
export const PRODUCT_NAME = 'Hakemli';

export * from './hash';
export * from './dealing';
export * from './groups';
export * from './tags';
export * from './csv';
export * from './storageKey';
export * from './filters';
export * from './locale';
export * from './format';
export * from './catalog';
export * from './roles';
export * from './headers';
export * from './connectionRules';
export * from './media';
export * from './customerSetup';
export * from './rateLimit';
export * from './manifest';
export * from './forms';
export * from './textDiff';
export * from './waveform';
export * from './slices';
export * from './studies';
export * from './stats';
export * from './insights';
export * from './reports';
export * from './reviewer';
