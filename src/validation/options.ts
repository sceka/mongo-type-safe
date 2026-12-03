/** Shared option validation with operation-specific error messages. */
export function integerOption(operation: string, name: string, value: unknown,
	minimum: number, maximum: number): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
		throw new Error(`Invalid ${operation} option "${name}": expected an integer between ${minimum} and ${maximum}`);
	}
	return value;
}

export function validateSignal(operation: string, signal: AbortSignal | undefined): void {
	if (signal !== undefined && (signal === null || typeof signal.aborted !== "boolean" ||
		typeof signal.addEventListener !== "function" || typeof signal.removeEventListener !== "function" ||
		typeof signal.throwIfAborted !== "function")) {
		throw new Error(`Invalid ${operation} option "signal": expected an AbortSignal`);
	}
}
