"use client";

import { CodeBlock } from "@/components/code-block";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * SDK setup instructions. Pass `secretKey` only right after creating or rotating keys;
 * otherwise a placeholder is shown, since the secret is never stored.
 */
export function SetupSnippet({
  baseUrl,
  publicKey,
  secretKey,
}: {
  baseUrl: string;
  publicKey: string;
  secretKey?: string;
}) {
  const secret = secretKey ?? "sk-lf-...  # shown once when the keys were created";
  const env = `MINI_LANGFUSE_PUBLIC_KEY=${publicKey}
MINI_LANGFUSE_SECRET_KEY=${secret}
MINI_LANGFUSE_BASE_URL=${baseUrl}`;

  const ts = `import { MiniLangfuse } from "@mini-langfuse/sdk";

const lf = new MiniLangfuse({
  publicKey: process.env.MINI_LANGFUSE_PUBLIC_KEY!,
  secretKey: process.env.MINI_LANGFUSE_SECRET_KEY!,
  baseUrl: process.env.MINI_LANGFUSE_BASE_URL!,
});

const trace = lf.trace({ name: "chat", userId: "user-1", input: question });
const gen = trace.generation({ name: "answer", model: "claude-sonnet-4-5", input: messages });
gen.end({ output: answer, usage: { promptTokens: 812, completionTokens: 164 } });
trace.update({ output: answer });

await lf.flush(); // before a serverless function returns`;

  const curl = `curl -X POST ${baseUrl}/api/public/ingestion \\
  -u "${publicKey}:$MINI_LANGFUSE_SECRET_KEY" \\
  -H "content-type: application/json" \\
  -d '{"batch":[{"id":"evt-1","type":"trace-create","timestamp":"${new Date().toISOString()}","body":{"id":"trace-1","name":"hello"}}]}'`;

  return (
    <Tabs defaultValue="env" className="gap-3">
      <TabsList>
        <TabsTrigger value="env">1. Environment</TabsTrigger>
        <TabsTrigger value="ts">2. TypeScript SDK</TabsTrigger>
        <TabsTrigger value="curl">HTTP</TabsTrigger>
      </TabsList>
      <TabsContent value="env">
        <CodeBlock code={env} />
      </TabsContent>
      <TabsContent value="ts">
        <CodeBlock code={ts} />
      </TabsContent>
      <TabsContent value="curl">
        <CodeBlock code={curl} />
      </TabsContent>
    </Tabs>
  );
}
