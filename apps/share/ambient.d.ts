// Next's ambient types for `pnpm check`. The generated next-env.d.ts also points into .next, which does not exist on
// a clean clone and goes stale when a route is removed, so the check does not read it (tsconfig.check.json).
/// <reference types="next" />
/// <reference types="next/image-types/global" />
