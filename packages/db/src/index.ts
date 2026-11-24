/**
 * @hakemli/db: migrations, typed wrappers around the database's functions, and the database test harness.
 * The schema and its rules: docs/architecture/data-model.md and docs/engineering/database.md.
 */
export const PACKAGE_NAME = '@hakemli/db' as const;

export * from './rpc';
export * from './console';
export * from './connections';
export * from './datasets';
export * from './importer';
export * from './slices';
export * from './studies';
export * from './desk';
export * from './insights';
export * from './keys';
export * from './reports';
export * from './panels';
export * from './links';
export * from './reviewer';
export * from './staff';
