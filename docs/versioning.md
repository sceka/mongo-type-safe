# Preventing lost edits with versioned writes

[Back to the README](../README.md)

Two editors can read the same document and each save a different change. An
ordinary update by ID allows the later write to overwrite an earlier one.
Versioned writes include the version the editor read in the update condition.
One successful save changes the fields and increments that version together;
a stale save fails to match and throws `VersionConflictError`.

This follows MongoDB's documented
[single-document atomicity and expected-value filtering](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/).
No preliminary read or multi-document transaction is performed by the helper.

## Configure once, save with the version you read

With a connected `db` from the README:

```typescript
import { VersionConflictError, z } from "mongo-type-safe";

const articles = db.collection("articles", z.object({
  title: z.string().trim().min(1),
  tags: z.array(z.string()).default([]),
  version: z.number().int().nonnegative().default(0)
}));
const guarded = articles.versioned("version");
const { insertedId } = await articles.insertOne({ title: "Draft" });
const article = await articles.findById(insertedId);

if (article) {
  try {
    const saved = await guarded.patchById(article._id, article.version, { title: "Published" });
    console.log(saved.version, saved.result.modifiedCount);
  } catch (error) {
    if (error instanceof VersionConflictError) {
      // Reload and let the user review their changes against the current document.
      const current = await articles.findById(article._id);
      console.log("Changed or deleted since you opened it", current);
    } else {
      throw error;
    }
  }
}
```

`saved.version` is the next version to use. `saved.result` is the driver's native
`UpdateResult`. The version can be a custom required numeric root field such as
`revision`; identifier types are inferred, including explicitly declared string IDs.
Nested, nullable, optional or `_id` version fields are not supported.

Run `npm run example:versioning` against a disposable local MongoDB server. The
default database is `mongo_type_safe_versioning_example`; set `MONGODB_URI` to
override it. The example intentionally creates a stale editor and handles its
conflict. Source: [examples/versioning.ts](../examples/versioning.ts).

## Supported writes

| Method | Behavior |
| --- | --- |
| `patchById(id, expectedVersion, fields, options?)` | Assigns fields with `$set`, then advances the version |
| `updateById(id, expectedVersion, update, options?)` | Applies supported operators, then advances the version |
| `deleteById(id, expectedVersion, options?)` | Deletes only if the version still matches |

```typescript
const saved = await guarded.updateById(insertedId, 1, {
  $addToSet: { tags: { $each: ["typescript", "mongodb"] } }
});
await guarded.deleteById(insertedId, saved.version);
```

The update methods return `{ version, result }`; delete returns the native
`DeleteResult`. Missing documents and stale versions both cause
`VersionConflictError`: distinguishing them would require a second, potentially
stale read. The error exposes `code: "VERSION_CONFLICT"`, `id`, `versionKey` and
`expectedVersion`. It does not claim to know the current version.

Ordinary database or validation failures retain their own errors. A conflict can
be mapped to HTTP 409 by an application; the library has no HTTP dependency.
Do not automatically repeat a stale edit using a newly loaded version: review or
merge the user's intent first. Independent counters can often use `$inc` without
an editing workflow; use versioning when a write depends on the state you read.

## Guarantees and limits

- Every writer of a protected document must follow the version protocol.
  Ordinary `updateOne`, `patchById`, replacements and native driver writes remain
  available and do not advance the version automatically. Mixing in those writes
  can let a stale edit through. This is an opt-in writing interface, not a lock.
- The helper validates IDs, patches and operators even when the parent collection
  has `strict: false`. It rejects manual changes to the managed version field.
  Field parsing and final-document limitations are the same as for typed updates.
- Versions must be nonnegative safe integers. Both the expected and next values
  must satisfy the field schema unchanged. Overflow or a version schema bound is
  rejected before writing. A delete checks only the expected version.
- Existing documents need an initialized version. Missing versions conflict;
  they are not silently initialized. Audit and deliberately migrate old data
  before enabling versioned writes. Do not reuse an ID with a reset version if
  stale requests for the old document may still arrive.
- Updates never upsert. An unchanged assignment still advances the version once
  it matches; empty patch objects and an empty update document are rejected.
- Acknowledged writes are required, including inherited connection/collection
  write concern. `w: 0` is rejected before writing. Native options such as `session`,
  `comment` and acknowledged write concern are forwarded. Comparisons use simple
  collation so string IDs are exact; custom collation overrides are rejected.
- The version and field change are atomic for one document. This does not provide
  multi-document transactions, distributed locks, automatic merging or history.
  Network and write-concern failures can leave an uncertain outcome; do not treat
  them as proof that a conflict occurred or that no write took place.

Methods can be destructured without binding `this`. Public `VersionKey<T>`,
`VersionedPatch<T, Key>`, `VersionedUpdate<T, Key>`, `VersionedUpdateOptions`,
`VersionedDeleteOptions` and `VersionedWriteResult<T>` support reusable services.
