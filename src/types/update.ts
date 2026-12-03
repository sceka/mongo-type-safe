import type { PathValue, UpdateFieldPath } from "./paths";

export const updateOperators = ["$set", "$unset", "$inc", "$min", "$max", "$setOnInsert", "$push", "$addToSet", "$pullAll"] as const;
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

type IsUnion<T, Whole = T> = T extends Whole ? [Whole] extends [T] ? false : true : never;
type ArrayPath<T> = {
	[Path in MutablePath<T>]:
		0 extends 1 & StoredValue<T, Path> ? never
		: [StoredValue<T, Path>] extends [never] ? never
		: true extends IsUnion<StoredValue<T, Path>> ? never
		: StoredValue<T, Path> extends readonly unknown[]
			? number extends StoredValue<T, Path>["length"]
				? "0" extends keyof StoredValue<T, Path> ? never : Path
				: never
			: never;
}[MutablePath<T>];

type ArrayItem<T, Path extends string> = StoredValue<T, Path> extends readonly (infer Item)[] ? Item : never;
type ArrayFields<T, Remove extends boolean = false> = [ArrayPath<T>] extends [never] ? Record<string, never> : {
	[Path in ArrayPath<T>]?: Remove extends true
		? readonly ArrayItem<T, Path>[]
		: ArrayItem<T, Path> | { readonly $each: readonly ArrayItem<T, Path>[] };
};

/** Typed atomic updates over known fields; _id is writable only on insertion. */
export type SafeUpdate<T> = {
	$set?: FieldValues<T, MutablePath<T>>;
	$setOnInsert?: FieldValues<T, UpdateFieldPath<T>>;
	$unset?: FieldOperands<OptionalPath<T>, "" | 1 | true>;
	$inc?: FieldOperands<PathsOfType<T, number>, number>;
	$min?: FieldValues<T, PathsOfType<T, string | number | Date>>;
	$max?: FieldValues<T, PathsOfType<T, string | number | Date>>;
	$push?: ArrayFields<T>;
	$addToSet?: ArrayFields<T>;
	$pullAll?: ArrayFields<T, true>;
};

/** Fields to assign with $set; nested objects are replaced, dotted paths update individual children. */
export type Patch<T> = NonNullable<SafeUpdate<T>["$set"]>;
