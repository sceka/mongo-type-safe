# mongo-type-safe

Get compile-time safety for all your MongoDB CRUD operations, plus optional runtime validation using Zod. Runtime checks are enabled by default for extra safety, but can be disabled for zero runtime overhead.

---

## Features

-   **Type-safe CRUD**: Compile-time type checking for all MongoDB operations
-   **Zod integration**: Use your Zod schemas as the single source of truth
-   **With runtime validation**: Enforces schema correctness at both compile-time and runtime using Zod.
-   **Familiar API**: Mirrors the official MongoDB Node.js driver
-   **Typed nested filters**: Check dotted object paths and their values in TypeScript and at runtime
-   **Typed nested updates**: Validate assignments, numeric increments and removal of optional fields

---

## Installation

```bash
npm install mongo-type-safe zod@^3.25.75 mongodb@^6.17.0
```

Version 2 uses **Zod 3** and the **MongoDB Node.js driver 6**. Zod 4 schemas are
not supported by this release. See [CHANGELOG.md](./CHANGELOG.md) for migration notes.

---

## Quick Start

### 1. Recommended: Initialize db before importing models (Mongoose-like pattern)

**db.ts**

```typescript
import { MongoClient } from "mongodb";
export const client = new MongoClient("mongodb://localhost:27017");
```

**index.ts (entrypoint of your app)**

```typescript
import { client } from "./db";
await client.connect(); // Ensure connection before importing models
export const db = client.db("test-db");

// ...rest of your app
```

**userModel.ts**

```typescript
import { z } from "zod";
import { createSafeCollection } from "mongo-type-safe";
import { db } from "./index"; // or "./db" if you export db there

export const userSchema = z.object({
	name: z.string(),
	age: z.number().optional(),
	email: z.string().email()
});

export const safeUsers = createSafeCollection(db.collection("users"), userSchema);
```

**Anywhere in your app:**

```typescript
import { safeUsers } from "./userModel";

await safeUsers.insertOne({ name: "Marko", email: "marko@example.com" });
const user = await safeUsers.findOne({ name: "Marko" });
```

> **Note:** This pattern ensures that your models always have a ready-to-use, type-safe collection. Just make sure the db connection is established before any model is imported.

---

### 2. Model-only approach (if you want to create the collection on demand)

**userModel.ts**

```typescript
import { z } from "zod";

export const userSchema = z.object({
	name: z.string(),
	age: z.number().optional(),
	email: z.string().email()
});
```

**In your route/service/handler:**

```typescript
import { MongoClient } from "mongodb";
import { createSafeCollection } from "mongo-type-safe";
import { userSchema } from "./userModel";

async function main() {
	const client = new MongoClient("mongodb://localhost:27017");
	await client.connect();
	const db = client.db("test-db");

	// Create the type-safe collection on demand
	const safeUsers = createSafeCollection(db.collection("users"), userSchema);

	await safeUsers.insertOne({ name: "Marko", email: "marko@example.com" });
	const user = await safeUsers.findOne({ name: "Marko" });
	await safeUsers.updateOne({ name: "Marko" }, { $set: { age: 30 } });
	await safeUsers.deleteOne({ name: "Marko" });

	client.close();
}

main();
```

---

### 3. Model exports ready-to-use collection (if you have a global db instance)

**userModel.ts**

```typescript
import { z } from "zod";
import { createSafeCollection } from "mongo-type-safe";
import { db } from "./db"; // your global db instance

export const userSchema = z.object({
	name: z.string(),
	age: z.number().optional(),
	email: z.string().email()
});

export const safeUsers = createSafeCollection(db.collection("users"), userSchema);
```

**Anywhere in your app:**

```typescript
import { safeUsers } from "./userModel";

await safeUsers.insertOne({ name: "Marko", email: "marko@example.com" });
const user = await safeUsers.findOne({ name: "Marko" });
```

---

## Strict mode (optional)

By default, `createSafeCollection` **validates all filters and update objects at runtime** using the Zod schema you provide. This helps catch bugs early and keeps your data access safe and predictable.

### ✅ Default behavior (`strict: true`)

Runtime validation ensures only valid filter/update structures are allowed:

```typescript
const users = createSafeCollection(collection, userSchema);

await users.insertOne({ name: "Marko", age: 23 }); // ✅ OK

// 👇 TypeScript would normally catch this at compile time,
// but we use `as any` to simulate invalid data at runtime.
await users.insertOne({ name: 23 as any, age: "Marko" as any }); // ❌ Throws: Invalid document: expected string, received number
```

NOTE: as any is used to bypass TypeScript so we can demonstrate runtime validation. Without it, TypeScript would block the error before runtime.

### ✅ Disable validation (`strict: false`)

```typescript
const users = createSafeCollection(collection, userSchema, { strict: false });

await users.insertOne({ name: "Marko", age: 23 }); // ✅ allowed

// 👇 Still compiles because we forced the types,
// but now no runtime validation is applied either.
await users.insertOne({ name: 23 as any, age: "Marko" as any }); // ✅ no error thrown
```

## API Overview

All methods are type-safe and mirror the MongoDB driver:

-   `insertOne(doc, options?)`
-   `insertMany(docs, options?)`
-   `findOne(filter, options?)`
-   `find(filter, options?)`
-   `updateOne(filter, update, options?)`
-   `updateMany(filter, update, options?)`
-   `deleteOne(filter, options?)`
-   `deleteMany(filter, options?)`
-   `replaceOne(filter, newDocument, options?)`
-   `findOneAndUpdate(filter, update, options?)`
-   `findOneAndReplace(filter, newDocument, options?)`
-   `findOneAndDelete(filter, options?)`
-   `countDocuments(filter?, options?)`
-   `estimatedDocumentCount(options?)`
-   `distinct(key, filter?)`
-   `aggregate(pipeline, options?)`

See the source for full method signatures and JSDoc documentation.

---

## Type Safety

-   All filters, updates, and documents are checked at compile time against your Zod schema.
-   Invalid field names or types will cause TypeScript errors before you run your code.

---

## Typed nested filters

Use MongoDB dot notation to query a field inside an embedded object. The path
and its value are checked against your Zod schema:

```typescript
import { z } from "zod";
import { createSafeCollection, type TypedFilter } from "mongo-type-safe";

const schema = z.object({
	profile: z.object({
		address: z.object({ city: z.string() })
	}).optional(),
	stats: z.object({ views: z.number() })
});

const users = createSafeCollection(db.collection<z.infer<typeof schema>>("users"), schema);

const filter: TypedFilter<z.infer<typeof schema>> = {
	"profile.address.city": { $in: ["Bar", "Podgorica"] },
	"stats.views": { $gte: 10 }
};

await users.find(filter).toArray();
await users.countDocuments({ "profile.address.city": "Bar" });
await users.updateMany(filter, { $set: { stats: { views: 20 } } });

// TypeScript errors: unknown path and incorrect value type.
// users.find({ "profile.address.citty": "Bar" });
// users.find({ "stats.views": { $gte: "ten" } });
```

The same filter type is used by every method that accepts a filter, including
updates, deletes, replacements, counts and the filter argument of `distinct`.
With `strict: true`, invalid paths and operands are rejected before calling the
MongoDB driver. With `strict: false`, TypeScript checking remains enabled.

### Operators

- All fields: `$eq`, `$ne`, `$in`, `$nin`, `$exists` and field-level `$not`.
- Strings, numbers and dates: `$gt`, `$gte`, `$lt` and `$lte`.
- Strings: `$regex` with a `RegExp` operand.
- Logical groups: nonempty `$and`, `$or` and `$nor` arrays, including nested groups.

```typescript
await users.find({
	$or: [
		{ "profile.address.city": { $regex: /^Bar$/ } },
		{ "stats.views": { $not: { $lt: 100 } } }
	]
}).toArray();
```

`$not` belongs inside a field condition. Earlier versions accepted top-level
`$not` during validation, although MongoDB does not support that query shape.
Use a field-level `$not` or a `$nor` group instead. Unknown field operators are
now rejected consistently, including in later logical branches.

### Scope and limits

- Paths contain at most **eight segments**, including the top-level field.
  This bounds recursive schemas and TypeScript's type expansion.
- Plain object fields support optional, nullable, default, catch, branded,
  readonly, lazy and refinement wrappers. Object unions expose the known paths of their variants.
- An optional or nullable parent does not make a required leaf nullable.
  Use `$exists` to query missing fields.
- Arrays, dates, BSON values, maps, sets and dynamic records are leaves.
  Array indices, positional operators and paths through array elements are not supported.
- Object-valued transforms, preprocessors and intersections are opaque to path
  traversal. Use explicit `z.object` fields for dotted queries.
- Schema keys containing dots, null characters, or a leading `$`, and empty
  keys, are excluded from dotted paths.
- Filters are forwarded unchanged. A whole embedded object uses MongoDB's
  document equality semantics; a dotted path matches an individual field.
- These rules describe **filter arguments**. See below for update payload rules.
  Projection inference, aggregation stages and the `distinct` result key retain their existing APIs.

`FieldPath<T>` and `PathValue<T, Path>` are also exported for reusable query utilities.

## Typed nested updates

`updateOne`, `updateMany` and `findOneAndUpdate` accept typed dotted paths in
atomic update documents. For a schema with `profile.address.city: z.string()`,
`profile.bio: z.string().optional()` and `stats.views: z.number()`:

```typescript
await users.updateOne(
	{ "profile.address.city": "Bar" },
	{
		$set: { "profile.address.city": "Budva" },
		$inc: { "stats.views": 1 },
		$unset: { "profile.bio": "" }
	}
);
```

The exported `SafeUpdate<T>` type can be used for reusable updates.
`UpdateFieldPath<T>` exposes the supported paths without the driver's permissive
string index signatures.

### Update rules

| Operator | Supported fields and values |
| --- | --- |
| `$set` | Known paths with values matching the field schema |
| `$inc` | Non-nullable numeric fields; a finite positive, negative or zero numeric delta |
| `$unset` | Optional fields only; use `""`, `1` or `true` as the marker |
| `$setOnInsert` | Known paths with matching values, including an explicitly modeled `_id` |
| `$min`, `$max` | Non-nullable string, number or date fields with matching values |

An optional parent does not make a required child optional: you may remove an
optional `profile` object, but not its required `profile.address.city` field.
Nullable fields remain required unless they are also optional. Fields with Zod
defaults are required in the stored output and cannot be removed with `$unset`.
An outer `.optional()` makes a defaulted field optional again.

`_id` is immutable outside `$setOnInsert`. Empty operator payloads, such as
`{ $set: {} }`, are accepted as no-ops; an empty update document `{}` is rejected.
Runtime validation also rejects overlapping paths, both across operators and
within a single operator. For example, updating `profile` and
`profile.address.city` together is a conflict.

### Parsing and limitations

With runtime validation enabled, assignment values are parsed with their Zod
field schemas. The parsed values, including supported defaults and transforms,
are sent to MongoDB in a new update object; the caller's object is not mutated.
Unknown dotted paths are rejected. For whole-object replacements, the original
Zod schema controls whether unknown properties are stripped or rejected.

TypeScript assignment types describe stored output values, as in the existing
insert API. Type-changing transforms therefore need schemas whose accepted
inputs also cover those values. Explicit `undefined` values are rejected at
runtime; use `$unset` for optional fields. TypeScript's treatment of explicit
`undefined` in optional properties depends on `exactOptionalPropertyTypes` in
the consuming project's configuration.

Update paths use the same eight-segment limit as filters. Arrays and dynamic
records can be replaced as a whole; element/index/positional updates are not
supported. Union-valued fields must also be replaced as a whole, so a dotted
write cannot independently change a variant's discriminator or payload.

Validation checks the patch, without reading existing documents. It cannot
guarantee the final document satisfies numeric bounds, cross-field refinements
or all required fields during an upsert. For example, an increment delta is not
checked against the counter's minimum: a field with `.min(10)` can be incremented
by `1`. MongoDB may reject traversal through a stored `null` parent. Use database
validation or application-level checks when final-document invariants matter.

`strict: false` bypasses runtime update validation and parsing and forwards the
original update object. Compile-time checking remains enabled.

## Development checks

```bash
npm ci
npm run build
npm run test:types
npm run test:unit
```

`test:types` checks valid calls and calls marked with `@ts-expect-error`; it fails
if an invalid path or value stops producing a compiler error. The build emits
JavaScript and `.d.ts` declarations into `dist`.

Run `npm test -- --runInBand` for the complete suite. Integration tests require
a local MongoDB instance on `mongodb://localhost:27017`. The original integration
tests modify the `test-db` database; use a disposable test server.

## Zod Integration

-   Use your Zod schemas to define the shape of your documents.
-   The wrapper automatically infers TypeScript types from your Zod schema.

---

## License

MIT

```

```
