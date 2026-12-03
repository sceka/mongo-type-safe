import type { AnyZodObject } from "zod";
import type { PaginationOptions } from "../types/pagination";
import { integerOption, validateSignal } from "../validation/options";
import { resolveSort } from "./sort";

export function normalizePaginationOptions<T>(schema: AnyZodObject, options: PaginationOptions<T>) {
	if (options === null || typeof options !== "object" || Array.isArray(options)) {
		throw new Error("Invalid pagination options: expected an options object");
	}
	validateSignal("pagination", options.signal);
	if (options.after !== undefined && (typeof options.after !== "string" || options.after.length === 0)) {
		throw new Error('Invalid pagination option "after": expected a nonempty token');
	}
	return {
		filter: options.filter === undefined ? {} : options.filter,
		fields: resolveSort(schema, options.sort),
		limit: integerOption("pagination", "limit", options.limit === undefined ? 20 : options.limit, 1, 100),
		after: options.after,
		signal: options.signal
	};
}
