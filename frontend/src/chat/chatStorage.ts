/**
 * مفتاح المحادثات مربوط بالـ userId، فكل حساب ليه محادثاته لوحده على نفس الجهاز.
 */
export const chatsKey = (userId: string): string => `sanad:chats:${userId}`;

/** المفاتيح القديمة اللي من غير userId: بتتمسح ومبتتقراش تاني */
const LEGACY_KEYS = ["sanad_conversations_v1", "sanad_chat_v1"];

export function removeLegacyChatKeys(): void {
  try {
    LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // التخزين مش متاح: مفيش حاجة نمسحها
  }
}
