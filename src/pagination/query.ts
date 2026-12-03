import type { Document } from "mongodb";
import type { CursorScalar } from "./cursor";
import type { SortField } from "./sort";

/** Lexicographic continuation: earlier fields equal, the next field strictly advances. */
export function continuationFilter(fields: readonly SortField[], values: readonly CursorScalar[]): Document {
	const alternatives = fields.map((field, index) => {
		const branch: Document = Object.create(null);
		for (let previous = 0; previous < index; previous++) branch[fields[previous].path] = values[previous];
		branch[field.path] = { [field.direction === 1 ? "$gt" : "$lt"]: values[index] };
		return branch;
	});
	return alternatives.length === 1 ? alternatives[0] : { $or: alternatives };
}

export function documentValue(document: unknown, path: string): unknown {
	let value: unknown = document;
	for (const segment of path.split(".")) {
		if (value === null || typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, segment)) {
			throw new Error(`Invalid pagination value: missing sort field "${path}"`);
		}
		value = (value as Record<string, unknown>)[segment];
	}
	return value;
}
