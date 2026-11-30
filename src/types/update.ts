import type { PathValue, UpdateFieldPath } from "./paths";

export const updateOperators = ["$set", "$unset", "$inc", "$min", "$max", "$setOnInsert"] as const;
export type UpdateOperator = (typeof updateOperators)[number];

type MutablePath<T> = Exclude<UpdateFieldPath<T>, "_id" | `_id.${string}`>;
type StoredValue<T, Path extends string> = Exclude<PathValue<T, Path>, undefined>;

type PathsOfType<T, Value> = {
	[Path in MutablePath<T>]:
		0 extends 1 & StoredValue<T, Path> ? never
		: [StoredValue<T, Path>] extends [never] ? never
		: [StoredValue<T, Path>] extends [Value] ? Path : never;
}[MutablePath<T>];

type OptionalPath<T> = {
	[Path in MutablePath<T>]: undefined extends PathValue<T, Path> ? Path : never;
}[MutablePath<T>];

type FieldValues<T, Paths extends string> = [Paths] extends [never] ? Record<string, never> : {
	[Path in Paths]?: StoredValue<T, Path>;
};

type FieldOperands<Paths extends string, Operand> = [Paths] extends [never]
	? Record<string, never>
	: { [Path in Paths]?: Operand };

/** Typed atomic updates over known fields; _id is writable only on insertion. */
export type SafeUpdate<T> = {
	$set?: FieldValues<T, MutablePath<T>>;
	$setOnInsert?: FieldValues<T, UpdateFieldPath<T>>;
	$unset?: FieldOperands<OptionalPath<T>, "" | 1 | true>;
	$inc?: FieldOperands<PathsOfType<T, number>, number>;
	$min?: FieldValues<T, PathsOfType<T, string | number | Date>>;
	$max?: FieldValues<T, PathsOfType<T, string | number | Date>>;
};
