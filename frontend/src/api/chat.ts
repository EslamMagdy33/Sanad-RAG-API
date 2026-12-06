import { ApiError, API_BASE_URL, authHeader, notifyUnauthorized } from "./client";
import type { components } from "./schema";

export type ChatEvent = components["schemas"]["ChatEvent"];
export type Source = components["schemas"]["Source"];

type StreamOptions = {
  question: string;
  documentId?: string;
  signal?: AbortSignal;
  onEvent: (event: ChatEvent) => void;
};

/**
 * POST /api/query بـ Server-Sent Events.
 * EventSource مش بيدعم Authorization header، فبنقرا الـ stream بنفسنا.
 * بيقفل عند `done` أو `error`.
 */
export async function streamQuery({ question, documentId, signal, onEvent }: StreamOptions): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...authHeader() },
      body: JSON.stringify({ question, documentId: documentId ?? null }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, "network", "network");
  }

  if (!res.ok || !res.body) {
    if (res.status === 401) notifyUnauthorized();
    const problem = (await res.json().catch(() => null)) as { title?: string; code?: string } | null;
    throw new ApiError(res.status, problem?.code, problem?.title ?? `Request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");

        const data = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data) continue;

        const event = JSON.parse(data) as ChatEvent;
        onEvent(event);

        if (event.type === "done" || event.type === "error") {
          finished = true;
          break;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
