import { kraftyouBotPost } from "../city-feed.ts";

export type AdminTab = "published" | "not_published" | "queued" | "all";

export type PublicationStatus = "published" | "queued" | "not_published";

export type StatusTone = "live" | "wait" | "fail" | "hide";

export type StatusInput = {
  source: string;
  title: string;
  body: string;
  hiddenReason: string | null;
  rewrittenBody: string | null;
  rewriteAttempts: number;
  hasOverride: boolean;
};

export type PublicationView = {
  status: PublicationStatus;
  label: string;
  reason: string | null;
  tone: StatusTone;
};

const HIDE_LABEL: Record<string, string> = {
  failed: "Ошибка редактуры DeepSeek (ответ не получен после 3 попыток)",
  bot_filter: "Скрыто фильтром слова «бот»",
  duplicate: "Склеено с другой публикацией (дубль)",
  illegal: "незаконные действия",
  insults: "оскорбления",
  unverified_accusation: "непроверенные обвинения",
  other_town: "другой город",
  spam: "спам",
  moderation: "модерация",
  admin: "Скрыто вручную",
};

export function asAdminTab(value: string | null | undefined): AdminTab {
  if (value === "not_published" || value === "queued" || value === "all") return value;
  return "published";
}

function hiddenOf(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function rewrittenOf(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Совпадает с PUBLIC_WHERE ленты: hidden пуст и есть ручной пост, правка или пересказ. */
export function isPublicArchiveRow(input: StatusInput): boolean {
  if (hiddenOf(input.hiddenReason)) return false;
  if (input.source === "krasno") return true;
  if (input.hasOverride) return true;
  return Boolean(rewrittenOf(input.rewrittenBody));
}

function hideReasonText(reason: string): string {
  if (reason === "failed") return HIDE_LABEL.failed;
  if (reason === "bot_filter") return HIDE_LABEL.bot_filter;
  if (reason === "duplicate") return HIDE_LABEL.duplicate;
  return `Отклонено редактурой: ${HIDE_LABEL[reason] ?? reason}`;
}

export function photoCleanLabel(state: string | null | undefined, hasImage: boolean): string {
  if (!hasImage) return "Без фото";
  if (state === "ok") return "Фото очищено";
  if (state === "pending") return "Фото ждёт чистки";
  if (state === "failed") return "Фото не очистилось";
  if (state === "none") return "Фото без чистки";
  return state?.trim() ? `Фото: ${state}` : "Фото без чистки";
}

export function classifyPublication(input: StatusInput): PublicationView {
  if (isPublicArchiveRow(input)) {
    return { status: "published", label: "На сайте", reason: null, tone: "live" };
  }
  const hidden = hiddenOf(input.hiddenReason);
  const rewritten = rewrittenOf(input.rewrittenBody);
  const attempts = Number.isFinite(input.rewriteAttempts) ? input.rewriteAttempts : 0;
  const bot = kraftyouBotPost(input.source, input.title, input.body);
  if (
    !hidden &&
    !rewritten &&
    !input.hasOverride &&
    input.source !== "krasno" &&
    attempts < 3 &&
    !bot
  ) {
    return {
      status: "queued",
      label: "В очереди",
      reason: "Ждёт редактуры DeepSeek",
      tone: "wait",
    };
  }
  if (bot && !hidden) {
    return {
      status: "not_published",
      label: "Скрыто",
      reason: HIDE_LABEL.bot_filter,
      tone: "hide",
    };
  }
  if (hidden === "failed" || hidden.startsWith("failed:") || (attempts >= 3 && !rewritten)) {
    const code = hidden.startsWith("failed:") ? hidden.slice("failed:".length).trim() : "";
    const detail =
      code === "verbatim"
        ? "Ошибка редактуры DeepSeek: текст получился слишком похожим на оригинал (после 3 попыток)"
        : code === "truncated"
          ? "Ошибка редактуры DeepSeek: ответ оборвался на середине (после 3 попыток)"
          : code === "invalid"
            ? "Ошибка редактуры DeepSeek: некорректный формат ответа (после 3 попыток)"
            : code === "timeout"
              ? "Ошибка редактуры DeepSeek: превышено время ожидания (после 3 попыток)"
              : code === "triage"
                ? "Ошибка редактуры DeepSeek: сбой на этапе первичной проверки (после 3 попыток)"
                : HIDE_LABEL.failed;
    return {
      status: "not_published",
      label: "Ошибка",
      reason: detail,
      tone: "fail",
    };
  }
  if (hidden === "admin") {
    return {
      status: "not_published",
      label: "Скрыто вручную",
      reason: "Скрыто вручную редакцией",
      tone: "hide",
    };
  }
  if (hidden) {
    return {
      status: "not_published",
      label: "Скрыто",
      reason: hideReasonText(hidden),
      tone: "hide",
    };
  }
  return {
    status: "not_published",
    label: "Не на сайте",
    reason: "Не вышло на сайт",
    tone: "hide",
  };
}
