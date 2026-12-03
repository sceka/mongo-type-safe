# mongo-type-safe

MongoDB collections with TypeScript inference and Zod validation. Define a schema
once, use familiar CRUD methods, and add audits or cursor pagination when needed.

## Install

```bash
npm install mongo-type-safe
```

Includes **Zod 3** and the **MongoDB Node.js driver 6** as dependencies. Import the
compatible `z` schema builder from this package. Existing Zod 3 schemas are also
supported; Zod 4 schemas are not.

Version 3 includes setup and CRUD helpers, typed array updates, versioned writes,
audits and pagination. Upgrading from version 2? Read the
[migration guide](./docs/migration-v3.md) for changes to document inputs and parsing.

## Quick start

Connect once and pass a schema directly to `db.collection()`. No document
interface, `z.infer`, driver collection generic, or model registration is needed.

```typescript
import { connect, z } from "mongo-type-safe";

async function main() {
  const db = await connect("mongodb://127.0.0.1:27017/my-app");

  try {
    const users = db.collection("users", z.object({
      name: z.string().trim().min(1),
      email: z.string().email(),
      profile: z.object({ city: z.string(), bio: z.string().optional() }),
      views: z.number().int().nonnegative().default(0),
      createdAt: z.date().default(() => new Date())
    }));

    const { insertedId } = await users.insertOne({
      name: "  Marko  ",
      email: "marko@example.com",
      profile: { city: "Bar" }
    });

    // name is stored as "Marko"; views and createdAt receive their defaults.
    const user = await users.findById(insertedId);
    const list = await users.findMany({ "profile.city": "Bar" }, { limit: 20 });
    console.log(user, list);
  } finally {
    await db.close();
  }
}

main().catch(console.error);
```

`findMany()` returns an array. `find()` returns the driver's cursor for streaming,
sorting and other cursor operations. Both, and `findOne()`, accept an omitted
filter. Deletions and updates require an explicit filter.

## Everyday operations

These examples use the `users` collection above, while its connection is open.

Use the helpers for common reads and assignments:

```typescript
const user = await users.findById(id); // Document or null.
await users.patchById(id, { name: "Marko", "profile.city": "Budva" });
await users.patchOne({ email: "marko@example.com" }, { name: "Marko" });
await users.deleteById(id);
```

`id` has the type of `insertedId`: `ObjectId` unless the schema declares another
identifier type. Strings are not automatically converted to ObjectId. Helpers
also work when destructured: `const { findById, patchById } = users`.

Patches assign only the supplied fields with `$set`. A dotted path changes one
child; `{ profile: { city: "Budva" } }` replaces the whole `profile` object.
Empty patches are rejected. Patches and deletes return the driver's write result,
including `matchedCount` / `modifiedCount` or `deletedCount`, rather than a document.
For increments and other atomic operators, use the standard update methods:

```typescript
// TypeScript checks field names and value types, including dotted paths.
await users.updateOne(
  { "profile.city": "Bar" },
  { $set: { "profile.city": "Budva" }, $inc: { views: 1 } }
);

// Only optional fields can be removed.
await users.updateMany({}, { $unset: { "profile.bio": "" } });

const count = await users.countDocuments({ views: { $gte: 10 } });
```

For tags, favorites and lists of objects, use typed array updates:

```typescript
const lists = db.collection("lists", z.object({ tags: z.array(z.string()).default([]) }));
const { insertedId } = await lists.insertOne({});

await lists.updateOne({ _id: insertedId }, { $push: { tags: "typescript" } });
await lists.updateOne({ _id: insertedId }, { $addToSet: { tags: { $each: ["typescript", "mongodb"] } } });
await lists.updateOne({ _id: insertedId }, { $pullAll: { tags: ["old"] } });
```

Element types are checked, and Zod parses each item before sending it to MongoDB.
`$addToSet` prevents new duplicates; it does not clean up existing duplicates.
Array length constraints require a complete document check. See the
[array update guide](./docs/arrays.md) for object items, supported modifiers and limits.

When multiple users may edit the same document, opt in to versioned writes:

```typescript
const articles = db.collection("articles", z.object({
  title: z.string(),
  version: z.number().int().nonnegative().default(0)
}));
const guarded = articles.versioned("version");
const { insertedId } = await articles.insertOne({ title: "Draft" });
const article = await articles.findById(insertedId);

if (article) {
  const saved = await guarded.patchById(article._id, article.version, { title: "Published" });
  console.log(saved.version); // 1; a second write with expected version 0 conflicts.
}
```

The condition and version increment run in one atomic document update. A stale
or missing document throws the exported `VersionConflictError`. All writers of
that document must follow the same version protocol; ordinary CRUD writes remain
available and do not advance versions automatically. See the
[concurrent editing guide](./docs/versioning.md) for conflict handling and limits.

For a bounded list, use pagination:

```typescript
const query = { sort: { createdAt: -1 as const }, limit: 20 };
const first = await users.paginate(query);

if (first.nextCursor !== null) {
  const next = await users.paginate({ ...query, after: first.nextCursor });
}
```

To inspect existing data without writing to it:

```typescript
const report = await users.audit({ maxDocuments: 10_000, sampleLimit: 5 });
console.log(report.scanned, report.valid, report.invalid, report.samples);
```

## Already have a MongoClient?

Wrap its `Db`; keep using your existing connection lifecycle:

```typescript
import { createSafeDb } from "mongo-type-safe";
import { userSchema } from "./schemas/user";

const db = createSafeDb(client.db("my-app"));
const users = db.collection("users", userSchema);
```

`createSafeDb()` does not connect or close the supplied client. `connect()` owns
its new client and provides `close()`. Use either once at application startup,
then pass the database or collections to your services. Avoid opening a new
connection for every request.

If your application imports `MongoClient` or `ObjectId` directly, declare a
compatible `mongodb@^6.17.0` dependency in that application.

Connection configuration stays explicit:

```typescript
const db = await connect(uri, {
  databaseName: "my-app",             // Optional override of the URI database.
  clientOptions: { maxPoolSize: 10 },  // Native MongoClient options.
  strict: true                       // Default; inherited by collections.
});

const users = db.collection("users", userSchema);
const unchecked = db.collection("legacy", userSchema, { strict: false });
```

If no database name is supplied in the URI or options, the MongoDB driver uses
its default database. `db.raw` exposes the native `Db` for indexes and other
operations. A connection created with `connect()` also exposes its native `client`.

## Existing collection wrappers

The original API remains available:

```typescript
import { createSafeCollection } from "mongo-type-safe";

const users = createSafeCollection(rawDb.collection("users"), userSchema);
```

You can adopt the database helper gradually. CRUD method names remain familiar:

| Task | Methods |
| --- | --- |
| Insert | `insertOne`, `insertMany` |
| Read | `findById`, `findOne`, `findMany`, `find` |
| Assign fields | `patchById`, `patchOne` |
| Atomic update | `updateOne`, `updateMany`, `findOneAndUpdate` |
| Replace | `replaceOne`, `findOneAndReplace` |
| Delete | `deleteById`, `deleteOne`, `deleteMany`, `findOneAndDelete` |
| Query utilities | `countDocuments`, `estimatedDocumentCount`, `distinct`, `aggregate` |
| Inspect or page | `audit`, `paginate` |
| Concurrent editing | `versioned(key).patchById`, `.updateById`, `.deleteById` |

`insertMany` accepts native options such as `{ ordered: false }`. Use `find()` for
a cursor, `paginate()` for bounded pages, or `findMany()` when an array fits your
use case. Aggregation stages and projection result types are not inferred from Zod.

## Validation in brief

- Full-document writes accept schema **inputs**, apply defaults and transforms,
  and send parsed copies. Reads are typed as stored **outputs**, including `_id`.
- Filters and atomic updates check supported fields and operators. They do not
  prove that the final document satisfies every cross-field or numeric constraint.
- Normal reads are typed without full-document runtime validation. `audit()` checks
  existing documents against the schema.
- Runtime checks are enabled by default. `strict: false` bypasses CRUD parsing and
  validation; supply already normalized data in that mode.
- Nested paths have an eight-segment limit. Arrays, dynamic records and some opaque
  schemas have additional limits. See the guides before using advanced schemas.
## Guides

- [Filters, nested updates and identifiers](./docs/queries.md)
- [Validation, defaults and transforms](./docs/validation.md)
- [Typed array updates](./docs/arrays.md)
- [Preventing lost edits with versioned writes](./docs/versioning.md)
- [Upgrading from version 2](./docs/migration-v3.md)
- [Auditing existing data](./docs/auditing.md)
- [Pagination, tokens and indexes](./docs/pagination.md)
- [Migration and release notes](./CHANGELOG.md)

## Run the example and checks

From this source checkout, with a disposable local MongoDB server:

```bash
npm ci
npm run example
```

The example uses `mongodb://127.0.0.1:27017/mongo_type_safe_example`. Set
`MONGODB_URI` to change it. It inserts an example user and demonstrates reads,
an update, pagination and an audit. Source: [examples/quickstart.ts](./examples/quickstart.ts).

```bash
npm run build
npm run test:types
npm run test:unit
npm test -- --runInBand
```

The full suite requires MongoDB on `mongodb://localhost:27017`. Original integration
tests modify `test-db`; use a disposable server. Type checks cover the runnable
example and expected compiler errors. Builds emit JavaScript and declarations to `dist`.

## License

[MIT](./LICENSE)
