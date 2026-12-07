const TRACKING =
  /^(?:utm_[a-z0-9_]+|fbclid|gclid|gbraid|wbraid|yclid|ysclid|_openstat|mc_cid|mc_eid|igshid|igsh|si|feature|ref|ref_src|fb_action_ids|fb_action_types|fb_source|trk|trk_contact|trk_msg|trk_module|trk_sid|cmpid|cid|yclid|from|single)$/i;

/**
 * Канонический адрес: без меток, без www, t.me/s/канал/id и telegram.me → t.me/канал/id.
 */
export function canonicalUrl(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0]?.toLowerCase() === "s") parts.shift();
    const channel = parts[0]?.replace(/^@/, "").toLowerCase();
    const id = parts[1];
    if (channel && id && /^\d+$/.test(id)) return `https://t.me/${channel}/${id}`;
    if (channel && id) return `https://t.me/${channel}/${id.toLowerCase()}`;
    if (channel) return `https://t.me/${channel}`;
    return "https://t.me";
  }
  const drop: string[] = [];
  for (const key of url.searchParams.keys()) {
    if (TRACKING.test(key) || key.toLowerCase().startsWith("utm_")) drop.push(key);
  }
  for (const key of drop) url.searchParams.delete(key);
  url.searchParams.sort();
  const path = (url.pathname.replace(/\/+$/, "") || "").replace(/^$/, "");
  const qs = url.searchParams.toString();
  return `https://${host}${path}${qs ? `?${qs}` : ""}`;
}
