/** A conditional write matched neither a document nor its expected version. */
export class VersionConflictError extends Error {
	readonly code = "VERSION_CONFLICT";
	constructor(readonly id: unknown, readonly versionKey: string, readonly expectedVersion: number) {
		super(`Document is missing or "${versionKey}" no longer matches expected version ${expectedVersion}`);
		this.name = "VersionConflictError";
	}
}
