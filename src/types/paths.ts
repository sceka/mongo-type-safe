/** Shared limit for TypeScript recursion and runtime schema traversal. */
export const MAX_FIELD_PATH_DEPTH = 8;

type AtomicValue =
	| Date
	| RegExp
	| Uint8Array
	| ReadonlyMap<unknown, unknown>
	| ReadonlySet<unknown>
	| readonly unknown[]
	| { readonly _bsontype: string };

type FieldName<Key extends string> = Key extends
	| ""
	| `$${string}`
	| `${string}.${string}`
	| `${string}\0${string}`
	? never
	: Key;

type IsUnion<T, Whole = T> = T extends Whole ? [Whole] extends [T] ? false : true : never;

type ObjectPaths<T, Depth extends unknown[] = [], TraverseUnions extends boolean = true> =
	// Do not turn untyped schemas or open dictionaries into arbitrary string paths.
	0 extends 1 & T ? never
	: Depth["length"] extends typeof MAX_FIELD_PATH_DEPTH ? never
	: TraverseUnions extends false
		? true extends IsUnion<NonNullable<T>> ? never : ObjectFieldPaths<T, Depth, TraverseUnions>
		: ObjectFieldPaths<T, Depth, TraverseUnions>;

type ObjectFieldPaths<T, Depth extends unknown[], TraverseUnions extends boolean> =
	T extends AtomicValue ? never
	: T extends object
		? string extends keyof T ? never
			: {
				[Key in Extract<keyof T, string>]-?: FieldName<Key> extends never
					? never
					: Key | `${Key}.${ObjectPaths<T[Key], [...Depth, unknown], TraverseUnions>}`;
			}[Extract<keyof T, string>]
		: never;

/** Known object fields, including dotted paths up to eight segments deep. */
export type FieldPath<T> = ObjectPaths<T>;

/** Update paths treat union-valued fields as atomic to preserve variant invariants. */
export type UpdateFieldPath<T> = ObjectPaths<T, [], false>;

/** The value at a path; optional/nullable ancestors do not change the leaf type. */
export type PathValue<T, Path extends string> = T extends null | undefined ? never
	: Path extends `${infer Head}.${infer Tail}`
		? Head extends keyof T ? PathValue<T[Head], Tail> : never
		: Path extends keyof T ? T[Path] : never;
