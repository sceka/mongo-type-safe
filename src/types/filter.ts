import type { FieldPath, PathValue } from "./paths";

export const allowedOperators = [
	"$eq", "$ne", "$in", "$nin", "$exists", "$gt", "$gte", "$lt", "$lte",
	"$regex", "$and", "$or", "$nor", "$not"
] as const;

export type AllowedFilterOperator = (typeof allowedOperators)[number];

type ComparisonOperators<T> = [NonNullable<T>] extends [never] ? {}
	: [NonNullable<T>] extends [string | number | Date]
	? { $gt?: NonNullable<T>; $gte?: NonNullable<T>; $lt?: NonNullable<T>; $lte?: NonNullable<T> }
	: {};

type RegexOperator<T> = [NonNullable<T>] extends [never] ? {}
	: [NonNullable<T>] extends [string] ? { $regex?: RegExp } : {};

export type FilterOperators<T> = {
	$eq?: T;
	$ne?: T;
	$in?: T[];
	$nin?: T[];
	$exists?: boolean;
	$not?: FilterOperators<T>;
} & ComparisonOperators<T> & RegexOperator<T>;

/** A MongoDB filter over the known fields of a document. */
export type TypedFilter<T> = {
	[Path in FieldPath<T>]?: PathValue<T, Path> | FilterOperators<PathValue<T, Path>>;
} & {
	$or?: TypedFilter<T>[];
	$and?: TypedFilter<T>[];
	$nor?: TypedFilter<T>[];
};
