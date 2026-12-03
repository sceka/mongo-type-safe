# Typed array updates

[Back to the README](../README.md)

Use atomic updates to change tags, favorite IDs or lists of objects without
fetching and replacing an entire array. All three update methods support them:
`updateOne`, `updateMany` and `findOneAndUpdate`.

## Basic usage

With a connected `db` from the README:

```typescript
const lists = db.collection("lists", z.object({
  name: z.string(),
  tags: z.array(z.string().trim().min(1)).default([]),
  items: z.array(z.object({ sku: z.string(), quantity: z.number().int().positive() })).default([]),
  settings: z.object({ favorites: z.array(z.number()).optional() }).default({})
}));

const { insertedId } = await lists.insertOne({ name: "Reading" });
const filter = { _id: insertedId };

await lists.updateOne(filter, { $push: { tags: " typescript " } });
await lists.updateOne(filter, { $addToSet: { tags: { $each: ["typescript", "mongodb"] } } });
await lists.updateOne(filter, { $pullAll: { tags: ["typescript"] } });
// Stored tags: ["mongodb"].

await lists.updateOne(filter, { $push: { items: { sku: "book-a", quantity: 2 } } });
await lists.updateOne(filter, { $addToSet: { "settings.favorites": 42 } });
```

The element type is inferred. TypeScript rejects a number pushed to `tags`, an
incomplete `items` object or an array operation on a non-array field. Runtime
checks catch the same mistakes if TypeScript is bypassed. Readonly item lists
and `{ $each: [...] as const }` operands are accepted.

Run the complete example from this checkout with `npm run example:arrays` and a
disposable MongoDB server. Set `MONGODB_URI` to change its default database:
`mongodb://127.0.0.1:27017/mongo_type_safe_arrays_example`.
Source: [examples/arrays.ts](../examples/arrays.ts).

## Operator semantics

| Operator | Operand | Effect |
| --- | --- | --- |
| `$push` | An item or `{ $each: [...] }` | Appends items, including duplicates |
| `$addToSet` | An item or `{ $each: [...] }` | Adds items that are not already present |
| `$pullAll` | A list of item values | Removes all occurrences of the listed values |

`$addToSet` does not remove existing duplicates or guarantee array ordering.
Object equality uses the complete stored document, including field order.
`$pullAll` uses exact values, including object field order and nested array
order; it does not accept partial object predicates or `$in` conditions.
Use complete object values when removing object items.

For an array of arrays, pushing `[1, 2]` appends one array item. To append multiple
array items, use `{ $each: [[1, 2], [3]] }`. Empty `$each` and `$pullAll` lists are
accepted as no-ops. Adding to a missing optional array initializes that array;
MongoDB rejects a stored non-array value or traversal through a null parent.

See the MongoDB documentation for native
[$push](https://www.mongodb.com/docs/manual/reference/operator/update/push/),
[$addToSet](https://www.mongodb.com/docs/manual/reference/operator/update/addtoset/) and
[$pullAll](https://www.mongodb.com/docs/manual/reference/operator/update/pullall/) semantics.

## Parsing and limits

With runtime checks enabled, each operand item is parsed by the element's Zod
schema. Trimming, object policies, defaults within an item and supported
transforms follow that schema. Parsed copies are sent to MongoDB; frozen inputs
are supported and are not changed. This also applies to `$pullAll`: values are
normalized before exact comparison. Assignment types use stored output values;
use element schemas that accept those stored values.

Only `$each` is supported as an addition modifier. `$position`, `$sort`, `$slice`,
`$pull` predicates, numeric array indexes, positional paths and `arrayFilters`
updates are outside the typed API. Element objects with top-level `$` keys must
be passed through a `$each` list to distinguish them from modifier documents.

Array fields may be optional, defaulted, readonly or refined. Tuples, nullable
arrays and union-valued array fields are excluded. Opaque schemas and transforms
that produce an array cannot expose an element schema for runtime validation.
An optional parent does not make a nullable array safe to update.

Element checks do not validate the final array's `.min()`, `.max()`, `.nonempty()`
or custom array-level refinements. For example, pushing valid items can exceed
`.max(4)`, and removing items can empty a required array. Use database validation
or application checks to enforce final-document invariants; `audit()` can detect
violations afterwards. Existing invalid elements are not scanned by an update.

Conflicting operations on the same path, or on parent/child paths, are rejected.
`_id` remains immutable. Explicit undefined items and sparse operand slots are
rejected. Validation is synchronous, as with other CRUD operations.

`strict: false` forwards the original update without item parsing or runtime
checks. Compile-time types remain enabled. Native update options such as `session`
are forwarded, and return values retain the driver's normal behavior.
