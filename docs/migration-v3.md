# Upgrading from version 2

[Back to the README](../README.md)

Version 3 keeps `createSafeCollection` and the familiar MongoDB CRUD method names.
It adds database helpers, array updates, auditing, pagination and optional versioned
writes. The major version reflects changes to validated full-document writes.

## Writes accept schema inputs

`insertOne`, `insertMany`, `replaceOne` and `findOneAndReplace` accept the Zod input
type. Defaults may be omitted. When a schema changes a value's type, provide its
input instead of the stored output:

```typescript
const people = db.collection("people", z.object({
  age: z.string().transform(Number),
  active: z.boolean().default(true)
}));
await people.insertOne({ age: "25" });
// Stored: { age: 25, active: true, _id: ... }.
```

Reads, filters and atomic assignments still use stored output types. For fields
queried or assigned atomically, use schemas whose input also accepts those stored
values. The input-only string transform above cannot validate a numeric query
operand. See [validation](./validation.md) for the distinction.

## Parsed values reach MongoDB

Version 2 validated full documents but forwarded their original values. Version 3
forwards the parsed result. Trimming, defaults and transforms now affect stored
data. Unknown properties follow the object's Zod strip/strict/passthrough policy.
If extra fields were previously stored despite a stripping schema, declare them
or explicitly choose the object policy your application requires.

Atomic updates already used parsed assignment values in version 2 and continue
to do so. Normal reads remain typed without full-document runtime validation.
Use `audit()` to inspect existing data before changing its schema.

## Use returned identifiers

Validated inserts send parsed copies rather than the caller's original objects.
Do not rely on MongoDB mutating an input object to add its identifier:

```typescript
const input = { name: "Marko" };
const { insertedId } = await users.insertOne(input);
const user = await users.findById(insertedId);
```

For a batch, use the returned `insertedIds`. Explicit implicit-type `_id` values
are preserved even when absent from a strict application schema; declared `_id`
fields follow their schema. Declare custom identifier types explicitly.

## Runtime validation options

Ordinary CRUD methods with `strict: false` continue to forward original values,
without defaults or normalization. This is an opt-out from runtime checks rather
than a compatibility mode. Supply already normalized stored data in that mode.

`audit()`, `paginate()` and the opt-in `versioned(key)` interface always perform
the checks they need. Versioned writes do not change ordinary CRUD behavior:
all writers of a protected document must follow the same version protocol.

Zod 3 and MongoDB driver 6 remain the supported dependencies. Importing `z` from
`mongo-type-safe` is optional; existing compatible Zod 3 schemas still work.
