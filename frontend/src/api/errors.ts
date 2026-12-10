import { ApiError } from "./client";
import type { MessageKey } from "../i18n/messages";

/** أكواد الباك اللي ليها رسالة مترجمة */
const KNOWN_CODES = new Set([
  "document.empty",
  "document.too_large",
  "document.unsupported_type",
  "document.invalid_pdf",
  "document.not_found",
  "query.empty",
  "query.too_long",
  "query.document_not_ready",
  "ai.unavailable",
]);

/** بيحول كود الخطأ من الباك لمفتاح ترجمة، ولو الكود مش معروف بيرجّع الـ fallback */
export function messageKeyForCode(code: string | undefined, fallback: MessageKey): MessageKey {
  if (code === "network") return "err.network";
  if (code && KNOWN_CODES.has(code)) return `err.${code}` as MessageKey;
  return fallback;
}

export function errorKey(err: unknown, fallback: MessageKey): MessageKey {
  if (err instanceof ApiError) return messageKeyForCode(err.code, fallback);
  return fallback;
}
