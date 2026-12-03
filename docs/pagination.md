# Cursor pagination

[Back to the README](../README.md)

`paginate()` uses keyset pagination: the next page starts strictly after the last
returned tuple of sort values. It does not use an increasing `skip()` offset.

```typescript
const first = await users.paginate({
	filter: { views: { $gte: 10 } },
	sort: { views: -1 },
	limit: 20
});

console.log(first.items, first.hasNextPage);

if (first.nextCursor !== null) {
	const next = await users.paginate({
		filter: { views: { $gte: 10 } },
		sort: { views: -1 },
		limit: 20,
		after: first.nextCursor
	});
}
```

The result is `Page<T>`: `items`, `hasNextPage` and `nextCursor`. A terminal page
has `nextCursor: null`; do not request another page with that value. Page sizes
range from 1 to 100 and default to 20. The query reads at most `limit + 1` documents,
using the additional record to determine whether another page exists.

### Sort rules

- The default sort is `{ _id: 1 }`.
- Sort directions are `1` or `-1`, in the order the keys appear in the sort object.
- `_id` is appended when omitted, using the last field's direction. If explicitly
  supplied, `_id` must be last. At most eight fields are supported including `_id`.
- Sort fields must be required strings, finite numbers or dates, with one homogeneous
  BSON type. Optional/nullable fields, optional ancestors, arrays, mixed-type unions,
  dynamic records and paths inside union-valued containers are unsupported.
- Use ordinary Zod string/number/date schemas or refinements. Opaque transform and
  preprocess schemas are not supported as sort definitions. Stored values are used
  unchanged for continuation, even when schema validation would normalize them.
- Implicit `_id` values are assumed to be ObjectIds. Explicit `_id` schemas may use
  strings, numbers, dates or `z.instanceof(ObjectId)`. Mixed identifier types and
  object-valued identifiers are unsupported.
- Queries explicitly use simple (binary) collation, including their filters. This
  avoids inconsistent continuation under collection-level linguistic collations.

For a sort such as `{ createdAt: -1 }`, create an appropriate compound index
covering the filter and `{ createdAt: -1, _id: -1 }` with matching collation. This
method does not create indexes or guarantee performance without suitable indexes.

### Tokens and cancellation

The token preserves numbers, dates and ObjectIds, and is bound to the collection
namespace, filter and sort. Reuse the same filter, including its object-key order,
and sort on subsequent calls. The page size may change. Malformed, incompatible
or oversized tokens are rejected; tokens are limited to 16 KiB.

Tokens are base64url encoded, not encrypted or cryptographically signed. They
contain sort values and are not authorization credentials. Always apply the
application's tenant/authorization filters independently on every request.

Pass `signal: controller.signal` to cancel a request. Options, filters, tokens
and fetched sort values are validated even when CRUD `strict` mode is disabled.
The cursor is closed on success, cancellation or failure.

Pagination requires valid, homogeneous stored sort keys. It validates fetched
keys rather than the entire collection; use `audit()` to inspect legacy data.
For unchanged documents, equal sort values are disambiguated with `_id`, and a
deleted anchor does not prevent continuation. Requests are not a snapshot:
concurrent changes to sort values can cause documents to move across page boundaries.

`PaginationOptions<T>`, `PaginationSort<T>`, `PaginationField<T>` and `Page<T>`
are exported for application code. Projection, arbitrary collation, backwards
pagination and total counts are outside this API.
