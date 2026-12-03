# Changelog

## 3.0.0 — 2026-12-02

### Features and fixes

- Add opt-in optimistic concurrency through `collection.versioned(key)` with conditional patches, atomic updates and deletes.
- Export `VersionConflictError` and typed versioned options/results; atomically advance validated integer versions without upserts.
- Add a concurrent editing guide, runnable example and tests for competing writers, stale deletes and missing documents.
- Add typed `$push`, `$addToSet` and `$pullAll` updates for array fields, including nested paths.
- Support `$each`, readonly operands and per-item Zod parsing without mutating caller data.
- Add array update documentation, a runnable example, compiler checks and MongoDB integration tests.
- Add `findById`, `patchOne`, `patchById` and `deleteById` helpers with inferred identifier and field types.
- Export `Patch<T>` for reusable field assignments; patches reuse existing `$set` validation.
- Export the compatible `z` builder so basic usage needs one package and one import.
- Add `connect()` and `createSafeDb()` with schema-inferred collections and explicit connection ownership.
- Add `findMany()` and optional empty filters for `find()` and `findOne()`.
- Include implicit ObjectId identifiers in typed filters without requiring a schema field.
- Accept Zod inputs for full-document writes and persist parsed defaults/transforms; preserve implicit identifiers.
- Forward `insertMany` driver options and add a runnable quick start with focused documentation guides.
- Add typed keyset pagination with compound sorting, `_id` tie-breaking and validated continuation tokens.
- Support page-size limits, cancellation and token binding to collection/filter/sort context.
- Add `audit()` to inspect existing documents against the collection's Zod schema without writes.
- Support typed audit filters, scan limits, bounded error samples and AbortSignal cancellation.
- Validate documents sequentially with asynchronous Zod refinements and always close audit cursors.

### Breaking changes and migration

- Full-document writes now accept Zod input types, rather than output types. Existing
  calls using the output of a type-changing transform may need to provide its input instead.
- Validated inserts and replacements persist parsed values, including defaults,
  transformations and the schema's strip/strict/passthrough policy for unknown fields.
- Validated inserts send parsed copies. MongoDB-generated identifiers are returned
  in `insertedId` / `insertedIds` instead of being added to the caller's input objects.
- `strict: false` continues to forward original CRUD values without parsing.
  The new versioned write interface always validates its conditional writes.

See [the version 3 migration guide](./docs/migration-v3.md) for examples.

## 2.0.0 — 2026-11-30

### Added

- Typed dotted object paths for filters across reads, updates, deletes, replacements and counts.
- Typed nested `$set`, `$inc`, `$unset`, `$min`, `$max` and `$setOnInsert` payloads.
- Public `FieldPath`, `PathValue`, `UpdateFieldPath`, `TypedFilter` and `SafeUpdate` types.
- Compile-time regression tests and integration tests for nested filters and updates.
- Published TypeScript declarations and a prepack check that builds the package.

### Changed

- All collection methods use the same filter type and validate supported paths consistently.
- Validated update assignments use the parsed Zod values without mutating the caller's payload.
- Field traversal is limited to eight path segments. Arrays and dynamic records remain atomic values.
- `$min` and `$max` support matching non-nullable strings, numbers and dates.

### Breaking changes and migration

- Unknown update paths, incorrect operands and conflicting update paths are rejected.
  The permissive MongoDB driver index signatures no longer allow arbitrary update keys.
- `$unset` accepts only optional fields and the markers `""`, `1` and `true`.
  A nullable field or a required child of an optional parent cannot be removed.
  A defaulted output field remains required unless an outer `.optional()` is present.
- `_id` is writable only through `$setOnInsert` when explicitly modeled in the schema.
- `$inc` accepts finite numeric deltas for non-nullable numeric fields. It does not
  validate the final stored value against numeric bounds or cross-field constraints.
- Replace union-valued objects as a whole; updating independent variant paths is not supported.
- Use field-level `$not` or `$nor`. The previously accepted top-level `$not` shape is rejected.
- Explicit `undefined` assignments are rejected at runtime; use `$unset` for optional fields.
- Zod parsing may normalize update values, apply defaults, or strip unknown object properties
  according to the supplied schema. `strict: false` still bypasses runtime parsing and validation.

This release uses Zod 3 and MongoDB Node.js driver 6. TypeScript assignment types
describe stored output values. Update validation checks the patch, not the final
document; enforce final-document invariants in the database or application.
