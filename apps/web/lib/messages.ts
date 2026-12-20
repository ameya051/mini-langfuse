/**
 * Detects chat-style payloads so the UI can render role bubbles instead of raw JSON.
 * Handles the common shapes: OpenAI/Anthropic message arrays, a single message object,
 * `{ messages: [...] }`, and content given as an array of `{ type: "text", text }` parts.
 */

export type ChatMessage = {
  role: string;
  /** Plain text, when the content is text. */
  text: string | null;
  /** Content that isn't plain text (images, tool calls, tool results...), shown as JSON. */
  extra: unknown;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function toMessage(value: unknown): ChatMessage | null {
  if (!isObj(value) || typeof value.role !== "string") return null;
  const { role, content, ...rest } = value;
  const extraFields: Obj = {};
  for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== null) extraFields[k] = v;

  let text: string | null = null;
  const extraParts: unknown[] = [];
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const part of content) {
      if (typeof part === "string") texts.push(part);
      else if (isObj(part) && part.type === "text" && typeof part.text === "string")
        texts.push(part.text);
      else extraParts.push(part);
    }
    text = texts.length > 0 ? texts.join("\n") : null;
  } else if (content !== undefined && content !== null) extraParts.push(content);
  else if (Object.keys(extraFields).length === 0) return null;

  if (extraParts.length > 0) extraFields.content = extraParts;
  return {
    role: role as string,
    text,
    extra: Object.keys(extraFields).length > 0 ? extraFields : null,
  };
}

export function asChatMessages(value: unknown): ChatMessage[] | null {
  let candidates: unknown[] | null = null;
  if (Array.isArray(value)) candidates = value;
  else if (isObj(value) && Array.isArray(value.messages)) candidates = value.messages;
  else if (isObj(value) && typeof value.role === "string") candidates = [value];
  if (!candidates || candidates.length === 0) return null;

  const messages: ChatMessage[] = [];
  for (const c of candidates) {
    const m = toMessage(c);
    if (!m) return null;
    messages.push(m);
  }
  return messages;
}
