import type { Collection } from "mongodb";
import { z } from "zod";
import { createSafeCollection, type Page, type PaginationOptions } from "../src";

const schema = z.object({ name: z.string(), score: z.number(), createdAt: z.date(),
	stats: z.object({ views: z.number() }), optional: z.string().optional(), nullable: z.number().nullable(),
	profile: z.object({ city: z.string() }).optional(), tags: z.array(z.string()),
	mixed: z.union([z.string(), z.number()]) });
type User = z.infer<typeof schema>;
declare const raw: Collection<User>;
const users = createSafeCollection(raw, schema);
const options: PaginationOptions<User> = { sort: { createdAt: -1, "stats.views": 1 },
	filter: { score: { $gte: 10 } }, limit: 20, signal: new AbortController().signal };
const page: Promise<Page<User>> = users.paginate(options);
users.paginate();
users.paginate({ sort: { _id: 1 } });
declare const completed: Page<User>;
const name: string = completed.items[0].name;
if (completed.nextCursor !== null) users.paginate({ ...options, after: completed.nextCursor });
// @ts-expect-error Unknown sort field.
users.paginate({ sort: { nope: 1 } });
// @ts-expect-error Optional sort field.
users.paginate({ sort: { optional: 1 } });
// @ts-expect-error Nullable sort field.
users.paginate({ sort: { nullable: 1 } });
// @ts-expect-error A required leaf below an optional parent is not a required sort key.
users.paginate({ sort: { "profile.city": 1 } });
// @ts-expect-error Arrays are not scalar pagination keys.
users.paginate({ sort: { tags: 1 } });
// @ts-expect-error Mixed BSON types cannot be used for range continuation.
users.paginate({ sort: { mixed: 1 } });
// @ts-expect-error Directions are numeric 1 or -1.
users.paginate({ sort: { score: "desc" } });
// @ts-expect-error Filter values remain typed.
users.paginate({ filter: { "stats.views": "ten" } });
// @ts-expect-error A null cursor means there is no next page.
users.paginate({ after: completed.nextCursor });
// @ts-expect-error Projecting out keys would break continuation.
users.paginate({ projection: { name: 1 } });
