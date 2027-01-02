// Monetag postback: Monetag's server calls this URL after an ad impression or click.
// Set it in Monetag (SDK zone → Postback URL) exactly as Admin → Spin / Casino / Arcade / Aviator shows it:
//   https://<app>/monetag/postback?token=<token>&ymid={ymid}&event_type={event_type}&reward_event_type={reward_event_type}&telegram_id={telegram_id}
// A click marks that ad session as tapped (must_click → false), which lets a "Must click inside ad" session pay.
import { timingSafeEqual } from "node:crypto";

type Section = "spin" | "casino" | "arcade" | "aviator" | "battle";

const YMID = /^(spin|casino|arcade|aviator|battle)_\d{10,16}_[a-f0-9]{32}$/;

function sameToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

async function host(section: Section) {
  if (section === "spin") return import("./spin-host.server");
  if (section === "casino") return import("./casino-host.server");
  if (section === "aviator") return import("./aviator-host.server");
  if (section === "battle") return import("./battle-host.server");
  return import("./arcade-host.server");
}

const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function handleMonetagPostback(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const ymid = (q.get("ymid") ?? "").trim();
  const event = (q.get("event_type") ?? "").trim().toLowerCase();
  const m = YMID.exec(ymid);
  // Answer 200 to anything we will never use, so Monetag doesn't keep retrying it.
  if (!m) return text("ignored");
  const section = m[1] as Section;
  const h = await host(section);
  if (!sameToken(q.get("token") ?? "", h.monetagPostbackToken())) return text("forbidden", 403);
  if (event !== "click") return text("ok");

  const rows = ((await h.sb(`${section}_ad_sessions?ymid=eq.${encodeURIComponent(ymid)}&select=telegram_id`)) ?? []) as Array<{
    telegram_id: number | string;
  }>;
  const owner = rows[0] ? Number(rows[0].telegram_id) : 0;
  if (!owner) return text("ignored");
  const tg = (q.get("telegram_id") ?? "").trim();
  // Monetag sends the Telegram ID when it has it; a different ID means this tap isn't this player's.
  if (/^\d+$/.test(tg) && Number(tg) !== owner) return text("ignored");

  await h.sb(`${section}_ad_sessions?ymid=eq.${encodeURIComponent(ymid)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: { must_click: false },
  });
  return text("ok");
}
