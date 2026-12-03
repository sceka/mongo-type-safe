import type { WithId } from "mongodb";
import type { TypedFilter } from "./filter";
import type { UpdateFieldPath } from "./paths";

type RequiredValue<T, Path extends string> = [T] extends [NonNullable<T>]
	? Path extends `${infer Head}.${infer Tail}`
		? Head extends keyof T ? RequiredValue<T[Head], Tail> : never
		: Path extends keyof T ? T[Path] : never
	: never;

type IsScalar<Value> = 0 extends 1 & Value ? false
	: [Value] extends [never] ? false
	: [Value] extends [string] ? true
	: [Value] extends [number] ? true
	: [Value] extends [Date] ? true
	: false;

/** Required, homogeneous scalar fields; _id is also available when implicit. */
export type PaginationField<T> = "_id" | {
	[Path in UpdateFieldPath<T>]: IsScalar<RequiredValue<T, Path>> extends true ? Path : never;
}[UpdateFieldPath<T>];

export type PaginationSort<T> = Partial<Record<PaginationField<T>, 1 | -1>>;

export interface PaginationOptions<T> {
	filter?: TypedFilter<T>;
	/** Ordered sort fields. Defaults to { _id: 1 }; _id is appended when omitted. */
	sort?: PaginationSort<T>;
	/** Page size from 1 to 100; default 20. */
	limit?: number;
	after?: string;
	signal?: AbortSignal;
}

export interface Page<T> {
	items: WithId<T>[];
	nextCursor: string | null;
	hasNextPage: boolean;
}
