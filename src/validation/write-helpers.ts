import type { InferIdType } from "mongodb";
import type { TypedFilter } from "../types/filter";
import type { Patch, SafeUpdate } from "../types/update";

export function idFilter<T>(id: InferIdType<T>): TypedFilter<T> {
	if (id === undefined) throw new Error("An identifier is required");
	// Equality keeps object identifiers from being interpreted as query operators.
	// TypeScript cannot resolve the recursive path map while T remains generic.
	return { _id: { $eq: id } } as unknown as TypedFilter<T>;
}

export function patchUpdate<T>(fields: Patch<T>): SafeUpdate<T> {
	if (fields === null || typeof fields !== "object" || Array.isArray(fields) || Object.keys(fields).length === 0) {
		throw new Error("Expected a nonempty object of fields to patch");
	}
	return { $set: fields };
}
