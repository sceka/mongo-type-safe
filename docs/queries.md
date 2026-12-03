# Filters and updates

[Back to the README](../README.md)

## Nested filters

Use MongoDB dot notation to query a field inside an embedded object. The path
and its value are checked against your Zod schema:

```typescript
import { z } from "zod";
import type { TypedFilter } from "mongo-type-safe";

const schema = z.object({
	profile: z.object({
		address: z.object({ city: z.string() })
	}).optional(),
	stats: z.object({ views: z.number() })
});

const users = db.collection("users", schema);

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
| `$push`, `$addToSet` | Array fields; one matching item or `{ $each: [...] }` |
| `$pullAll` | Array fields; a list of matching values to remove |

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

Update assignment types describe stored output values. Full-document inserts
and replacements instead accept schema input values and persist parsed outputs.
For field-level updates, use schemas whose accepted inputs also cover stored values. Explicit `undefined` values are rejected at
runtime; use `$unset` for optional fields. TypeScript's treatment of explicit
`undefined` in optional properties depends on `exactOptionalPropertyTypes` in
the consuming project's configuration.

Update paths use the same eight-segment limit as filters. Arrays support whole
replacement and [typed array operators](./arrays.md); index and positional paths
are not supported. Dynamic records can be replaced as a whole.
Union-valued fields must also be replaced as a whole, so a dotted
write cannot independently change a variant's discriminator or payload.

Validation checks the patch, without reading existing documents. It cannot
guarantee the final document satisfies numeric bounds, cross-field refinements
or all required fields during an upsert. For example, an increment delta is not
checked against the counter's minimum: a field with `.min(10)` can be incremented
by `1`. MongoDB may reject traversal through a stored `null` parent. Use database
validation or application-level checks when final-document invariants matter.

`strict: false` bypasses runtime update validation and parsing and forwards the
original update object. Compile-time checking remains enabled.


## Identifiers and schema inputs

Filters include MongoDB `_id` automatically. Use an `ObjectId` for the implicit
identifier, or declare `_id` in your schema for custom identifiers.

Full-document inserts and replacements accept `z.input<typeof schema>` and
persist the parsed output. Queries use stored output types. For fields used in
filters, updates or audits, use schemas that also accept their stored values; an
input-only transform such as `z.string().transform(Number)` cannot validate
a numeric query operand with that same field schema.

## Shortcuts for common operations

`findById(id, options?)`, `patchById(id, fields, options?)` and
`deleteById(id, options?)` infer their identifier type from the collection.
The implicit type is `ObjectId`; custom `_id` schemas supply their stored type.
No string-to-ObjectId conversion takes place. An omitted or undefined ID is
rejected even with `strict: false`. ID filters use `$eq` so an object passed as
an ID is treated as an equality value rather than a query operator document.

`patchOne(filter, fields, options?)` and `patchById` translate fields into `$set`
and use the existing update validator. Field values use stored output types,
just like `updateOne`. Empty or malformed patch objects are rejected in every
mode. With runtime validation enabled, unknown paths, immutable identifiers,
undefined values and conflicting parent/child assignments are also rejected.
With `strict: false`, field validation and normalization are skipped.

```typescript
await users.patchOne({ name: "Marko" }, { "profile.address.city": "Budva" });
// Other address fields are preserved by the dotted assignment.
```

Nested object assignments replace that whole object; patches do not recursively
merge objects. Use dotted paths to preserve siblings, `$unset` through
`updateOne` to remove an optional field, and `$inc` to increment a counter.
A patch is not a document replacement: omitted fields are not filled with defaults.
A supplied field is still parsed by its field schema.

Patch methods return the native `UpdateResult`, delete methods return
`DeleteResult`, and `findById` returns a document or `null`. Native options are
forwarded, including read projections and update sessions/upserts. Normal reads
with projections keep the same result-type limitations as `findOne`.
By default a patch with no match does not insert anything; explicit
`{ upsert: true }` follows MongoDB update semantics and does not validate a
complete new document. Use `insertOne` for full-document validation.

For reusable assignments, import `Patch<T>` from the package. Helper functions
can be destructured from a collection without binding `this`.
