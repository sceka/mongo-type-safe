import type { Abortable, Collection, Filter, FindOptions, WithId } from "mongodb";
import type { AnyZodObject, TypeOf } from "zod";
import type { Page, PaginationOptions } from "../types/pagination";
import { validateFilterAsync } from "../util/validate";
import { cursorScope, decodeCursor, encodeCursor, validateScalar } from "./cursor";
import type { CursorScalar } from "./cursor";
import { normalizePaginationOptions } from "./options";
import { continuationFilter, documentValue } from "./query";

/** Fetch a bounded page, with a unique _id tie-breaker and one lookahead document. */
export async function paginateCollection<TSchema extends AnyZodObject>(
	collection: Collection<TypeOf<TSchema>>,
	schema: TSchema,
	options: PaginationOptions<TypeOf<TSchema>> = {}
): Promise<Page<TypeOf<TSchema>>> {
	const { filter, fields, limit, after, signal } = normalizePaginationOptions(schema, options);
	signal?.throwIfAborted();
	await validateFilterAsync(filter, schema);
	const scope = cursorScope(collection.namespace, filter, fields);
	const anchor = after === undefined ? undefined : await decodeCursor(after, scope, fields);
	signal?.throwIfAborted();
	const query = anchor === undefined ? filter : { $and: [filter, continuationFilter(fields, anchor)] };
	const findOptions: FindOptions & Abortable = {
		sort: fields.map(field => [field.path, field.direction] as const),
		limit: limit + 1,
		collation: { locale: "simple" }
	};
	if (signal !== undefined) findOptions.signal = signal;
	const cursor = collection.find(query as Filter<TypeOf<TSchema>>, findOptions);
	const items: WithId<TypeOf<TSchema>>[] = [];
	let lastValues: CursorScalar[] = [];
	let failed = false;

	try {
		while (items.length <= limit) {
			signal?.throwIfAborted();
			const document = await cursor.next();
			signal?.throwIfAborted();
			if (document === null) break;
			const values: CursorScalar[] = [];
			for (const field of fields) values.push(await validateScalar(documentValue(document, field.path), field));
			signal?.throwIfAborted();
			items.push(document);
			if (items.length <= limit) lastValues = values;
		}
		const hasNextPage = items.length > limit;
		if (hasNextPage) items.pop();
		return { items, hasNextPage, nextCursor: hasNextPage ? encodeCursor(scope, lastValues) : null };
	} catch (error) {
		failed = true;
		throw error;
	} finally {
		try {
			await cursor.close();
		} catch (error) {
			if (!failed) throw error;
		}
	}
}
