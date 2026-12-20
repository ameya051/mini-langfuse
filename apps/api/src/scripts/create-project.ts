/**
 * Creates a project and prints its API keys. The secret key is shown once and only its
 * hash is stored.
 *
 *   bun run create-project "My project"
 */
import { createDb, projects } from "@mini-langfuse/shared/db";
import { generateKeyPair, hashSecret } from "../lib/keys";

const name = process.argv.slice(2).join(" ").trim() || "Default project";
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const { db, close } = createDb(url, { max: 1 });
const { publicKey, secretKey } = generateKeyPair();
const [project] = await db
  .insert(projects)
  .values({ name, publicKey, secretKeyHash: hashSecret(secretKey) })
  .returning({ id: projects.id });
await close();

const baseUrl =
  process.env.MINI_LANGFUSE_BASE_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;

console.log(`Created project "${name}" (${project?.id})

  MINI_LANGFUSE_PUBLIC_KEY=${publicKey}
  MINI_LANGFUSE_SECRET_KEY=${secretKey}
  MINI_LANGFUSE_BASE_URL=${baseUrl}

The secret key is shown only once. Store it now.

  import { MiniLangfuse } from "@mini-langfuse/sdk";

  const lf = new MiniLangfuse({
    publicKey: process.env.MINI_LANGFUSE_PUBLIC_KEY!,
    secretKey: process.env.MINI_LANGFUSE_SECRET_KEY!,
    baseUrl: process.env.MINI_LANGFUSE_BASE_URL!,
  });
`);
