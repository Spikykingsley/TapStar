import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { randomInt, randomUUID } from "node:crypto";
import { requireAdmin } from "./admin.server";
import { verifyInitData } from "./telegram.server";
import { supabaseAdmin as _admin } from "@/integrations/supabase/client.server";

const db = _admin as any;
const scopeSchema = z.enum(["main", "arcade", "casino", "spin", "aviator", "all"]);
const authSchema = z.object({ initData: z.string().min(1) });
const given = ["Aarav","Amara","Mateo","Sofia","Kai","Hana","Noah","Zara","Luca","Mila","Ravi","Amina","Leo","Nia","Ethan","Yuki","Mariam","Omar","Elena","Kofi","Isla","Theo","Aya","Dario","Lina","Ibrahim","Maya","Kenji","Ada","Rafael","Freya","Samir","Anika","Jonas","Leila","Emil","Tariq","Chloe","Niko","Sana"];
const family = ["Okoro","Mensah","Silva","Tanaka","Khan","Novak","Bello","Costa","Haddad","Kim","Müller","Patel","Diallo","Santos","Yamamoto","Adebayo","Ivanov","Garcia","Nakamura","Ali","Moreau","Ndlovu","Rossi","Chen","Andersson","Rahman","Dlamini","Petrov","Fischer","Osei"];
function makeUsername() {
  const a = given[randomInt(given.length)]!.normalize("NFKD").replace(/[^a-zA-Z]/g,"");
  const b = family[randomInt(family.length)]!.normalize("NFKD").replace(/[^a-zA-Z]/g,"");
  return (a + b).toLowerCase();
}
async function verifiedPlayer(initData:string, app:"main"|"arcade"|"casino"|"spin"|"aviator") {
  if(app==="main") return verifyInitData(initData).user;
  if(app==="arcade") return (await import("./arcade-host.server")).requireUser(initData);
  if(app==="casino") return (await import("./casino-host.server")).requireUser(initData);
  if(app==="spin") return (await import("./spin-host.server")).requireUser(initData);
  return (await import("./aviator-host.server")).requireUser(initData);
}


const sectionName: Record<string,string> = { main:"TapStar Main", arcade:"Pixel Rush Arcade", casino:"Lucky Verse Casino", spin:"Perfect Spin", aviator:"Aviator", all:"your wallet" };
const tokenFor = (scope:string) => {
  const name = scope==="aviator" ? "AVIATOR_BOT_TOKEN" : scope==="spin" ? "SPIN_BOT_TOKEN" : scope==="arcade" ? "ARCADE_BOT_TOKEN" : scope==="casino" ? "CASINO_BOT_TOKEN" : "TELEGRAM_BOT_TOKEN";
  return process.env[name]?.trim() || "";
};
const esc = (t:string) => t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const fmt = (n:number,c:string) => c==="TON" ? `${Number(n).toFixed(2)} TON` : `${Number(n).toLocaleString()} Stars`;

async function sendWith(token:string, chat_id:number, text:string) {
  if (!token) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ chat_id, text, parse_mode:"HTML", disable_web_page_preview:true }),
    });
    return r.ok;
  } catch (e) { console.error("[offers] telegram send failed", e); return false; }
}
/** Messages a player from the bot of the offer's section, falling back to the main bot. */
async function notifyOfferPlayer(telegram_id:number, scope:string, text:string) {
  if (await sendWith(tokenFor(scope), telegram_id, text)) return true;
  return scope!=="main" && sendWith(tokenFor("main"), telegram_id, text);
}
/** Messages every admin from the main bot. */
async function notifyOfferAdmins(text:string) {
  const { data } = await db.from("admins").select("telegram_id");
  for (const a of (data ?? []) as any[]) await sendWith(tokenFor("main"), Number(a.telegram_id), text);
}
/** Runs a write with the newer columns, and again without them if the database has not been updated yet. */
const missingColumn = (e:any) => !!e && /column|schema cache/i.test(String(e.message ?? "")) && /wallet|payment_ref/.test(String(e.message ?? ""));

function makeAmount(min: number, max: number, currency: "TON" | "STARS", used = new Set<string>()) {
  const scale = currency === "TON" ? 10000 : 1;
  const lo = Math.ceil(min * scale);
  const hi = Math.floor(max * scale);
  if (hi < lo) return Number(min.toFixed(currency === "TON" ? 4 : 0));
  const capacity = hi - lo + 1;
  if (used.size >= capacity) throw new Error("The selected amount range is too narrow to generate unique amounts. Increase the maximum or lower the minimum.");
  let value = randomInt(lo, hi + 1);
  while (used.has(String(value))) value = value === hi ? lo : value + 1;
  used.add(String(value));
  return currency === "TON" ? Number((value / scale).toFixed(4)) : value;
}

export const adminSearchOfferUsers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ initData: z.string(), search: z.string().max(80).default("") }).parse(d))
  .handler(async ({ data }) => {
    await requireAdmin(data.initData);
    const raw = data.search.trim();
    if (!raw) return { users: [] };
    const numeric = /^\d+$/.test(raw);
    const term = raw.replace(/^@/, "").replace(/[%,]/g, "");
    const lookup = (table:string,idCol:string) => numeric
      ? db.from(table).select(idCol+",username,first_name").eq(idCol,Number(term)).limit(80)
      : db.from(table).select(idCol+",username,first_name").ilike("username",`%${term}%`).limit(80);
    const lookups = await Promise.all([
      lookup("profiles","telegram_id"), lookup("arcade_players","tg_id"),
      lookup("casino_players","tg_id"), lookup("spin_players","tg_id"), lookup("aviator_players","tg_id"),
      ...(!numeric ? [
        db.from("profiles").select("telegram_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("arcade_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("casino_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("spin_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("aviator_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
      ] : []),
    ]);
    for (const r of lookups) if (r.error) throw new Error(r.error.message);
    const map = new Map<number, { telegram_id:number; username:string|null; first_name:string|null; apps:string[] }>();
    const add = (rows:any[],app:string,idCol:string) => (rows??[]).forEach((x:any)=>{
      const id=Number(x[idCol]); if(!id) return;
      const old=map.get(id)??{telegram_id:id,username:null,first_name:null,apps:[]};
      old.username=old.username??x.username??null; old.first_name=old.first_name??x.first_name??null;
      if(!old.apps.includes(app))old.apps.push(app); map.set(id,old);
    });
    add(lookups[0].data,"main","telegram_id"); add(lookups[1].data,"arcade","tg_id");
    add(lookups[2].data,"casino","tg_id"); add(lookups[3].data,"spin","tg_id"); add(lookups[4].data,"aviator","tg_id");
    if(!numeric){add(lookups[5].data,"main","telegram_id");add(lookups[6].data,"arcade","tg_id");add(lookups[7].data,"casino","tg_id");add(lookups[8].data,"spin","tg_id");add(lookups[9].data,"aviator","tg_id");}
    return { users:[...map.values()].sort((a,b)=>a.telegram_id-b.telegram_id).slice(0,80) };
  });

export const adminGenerateWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    initData: z.string(),
    telegram_ids: z.array(z.number().int().positive()).min(1).max(200),
    count: z.number().int().min(1).max(25),
    min_amount: z.number().min(0.5).max(100000000),
    max_amount: z.number().positive().max(100000000),
    currency: z.enum(["TON","STARS"]),
    app_scope: scopeSchema,
  }).refine(x=>x.max_amount>=x.min_amount,{message:"Maximum amount must be at least the minimum."}).refine(x=>x.currency!=="STARS"||x.app_scope==="main",{message:"Stars offers are only supported on TapStar Main."}).parse(d))
  .handler(async ({ data }) => {
    const admin = await requireAdmin(data.initData);
    const batch_id = randomUUID();
    const usedNames = new Set<string>();
    const uniqueName = () => {
      let name = makeUsername();
      while (usedNames.has(name)) {
        const extra = given[randomInt(given.length)]!.normalize("NFKD").replace(/[^a-zA-Z]/g,"").toLowerCase();
        name = extra + name;
      }
      usedNames.add(name);
      return name;
    };
    const usedAmounts = new Set<string>();
    const amountScale = data.currency === "TON" ? 10000 : 1;
    const amountCapacity = Math.floor(data.max_amount * amountScale) - Math.ceil(data.min_amount * amountScale) + 1;
    if (data.telegram_ids.length * data.count > amountCapacity) throw new Error("The selected amount range is too narrow to generate unique amounts. Increase the maximum or lower the minimum.");
    const rows = data.telegram_ids.flatMap(telegram_id => Array.from({length:data.count},()=>({
      batch_id, telegram_id, app_scope:data.app_scope, display_username:uniqueName(),
      amount:makeAmount(data.min_amount,data.max_amount,data.currency,usedAmounts), min_amount:data.min_amount, max_amount:data.max_amount, currency:data.currency,
      status:"pending", created_by:admin.id,
    })));
    const { data: inserted, error } = await db.from("admin_withdrawal_offers").insert(rows).select("*");
    if (error) throw new Error(error.message);
    const list = (inserted ?? []) as any[];
    let notified = 0;
    for (const telegram_id of data.telegram_ids) {
      const mine = list.filter(o => Number(o.telegram_id) === telegram_id);
      if (!mine.length) continue;
      const lines = mine.map(o => `• <b>${esc(o.display_username)}</b> — ${fmt(Number(o.amount), o.currency)}`).join("\n");
      const where = data.app_scope === "all" ? "any of your wallets" : `your ${sectionName[data.app_scope]} wallet`;
      const ok = await notifyOfferPlayer(telegram_id, data.app_scope,
        `💸 <b>New withdrawal offer${mine.length > 1 ? "s" : ""} for you</b>\n\n${lines}\n\nOpen the Wallet tab in ${where} to accept or reject ${mine.length > 1 ? "each one" : "it"}.`);
      if (ok) notified++;
    }
    return { batch_id, offers: list, notified, players: data.telegram_ids.length };
  });

export const adminListWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => authSchema.parse(d))
  .handler(async ({ data }) => {
    await requireAdmin(data.initData);
    const { data: offers, error } = await db.from("admin_withdrawal_offers").select("*").gte("created_at",new Date(Date.now()-5*60*60*1000).toISOString()).order("created_at",{ascending:false}).limit(1000);
    if (error) throw new Error(error.message);
    return { offers: offers ?? [] };
  });

export const adminEditWithdrawalOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    initData:z.string(), id:z.string().uuid(), change:z.enum(["username","amount","paid"]), amount:z.number().positive().max(100000000).optional(),
    payment_ref:z.string().trim().max(200).optional()
  }).parse(d))
  .handler(async ({ data }) => {
    await requireAdmin(data.initData);
    const patch: Record<string, unknown> = data.change==="username" ? {display_username:makeUsername()} :
      data.change==="amount" ? (data.amount ? {amount:data.amount} : {}) :
      {status:"paid",paid_at:new Date().toISOString()};
    if (data.change==="amount" && !data.amount) {
      const {data:current,error:readError}=await db.from("admin_withdrawal_offers").select("min_amount,max_amount,currency").eq("id",data.id).eq("status","pending").maybeSingle();
      if(readError) throw new Error(readError.message);
      if(!current) throw new Error("This offer is no longer pending.");
      patch.amount=makeAmount(Number(current.min_amount??1),Number(current.max_amount??1),current.currency);
    }
    if (!patch || !Object.keys(patch).length) throw new Error("Enter a valid amount.");
    if (data.change==="paid" && data.payment_ref) {
      patch.payment_ref = data.payment_ref;
    }
    const run = (body:Record<string,unknown>) => {
      let q=db.from("admin_withdrawal_offers").update(body).eq("id",data.id);
      q=data.change==="paid" ? q.eq("status","accepted") : q.eq("status","pending");
      return q.select("*").maybeSingle();
    };
    let {data:row,error}=await run(patch);
    let refSaved = data.change==="paid";
    if (missingColumn(error)) { const { payment_ref: _r, ...rest } = patch; refSaved = false; ({data:row,error}=await run(rest)); }
    if(error) throw new Error(error.message);
    if(!row) throw new Error(data.change==="paid" ? "Only accepted offers can be marked paid." : "This offer is no longer pending and cannot be regenerated.");
    if (data.change==="paid") {
      const paymentLine = data.payment_ref
        ? `\n<a href="${esc(data.payment_ref.startsWith("http") ? data.payment_ref : `https://tonviewer.com/transaction/${data.payment_ref}`)}">View the payment</a>`
        : "";
      await notifyOfferPlayer(Number(row.telegram_id), row.app_scope,
        `✅ <b>Your withdrawal has been paid</b>\n\n${fmt(Number(row.amount), row.currency)} (${esc(row.display_username)}) was sent.${paymentLine}`);
    }
    return {offer:row, refSaved};
  });

export const adminMarkAllAcceptedWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => authSchema.parse(d))
  .handler(async ({ data }) => {
    await requireAdmin(data.initData);
    const now = new Date().toISOString();
    const { data: rows, error } = await db.from("admin_withdrawal_offers")
      .update({ status: "paid", paid_at: now }).eq("status", "accepted")
      .gte("created_at", new Date(Date.now()-5*60*60*1000).toISOString())
      .select("id,telegram_id,app_scope,display_username,amount,currency");
    if (error) throw new Error(error.message);
    for (const row of (rows ?? []) as any[]) {
      await notifyOfferPlayer(Number(row.telegram_id), row.app_scope,
        `✅ <b>Your withdrawal has been paid</b>\n\n${fmt(Number(row.amount), row.currency)} (${esc(row.display_username)}) was marked paid by the admin.`);
    }
    return { count: rows?.length ?? 0 };
  });

export const respondToAllWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1),app_scope:z.enum(["main","arcade","casino","spin","aviator"]),wallet:z.string().trim().max(120).optional()}).parse(d))
  .handler(async ({data}) => {
    const user=await verifiedPlayer(data.initData,data.app_scope);
    const cutoff=new Date(Date.now()-5*60*60*1000).toISOString();
    const {data:pending,error}=await db.from("admin_withdrawal_offers").select("id,currency")
      .eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).eq("status","pending").gte("created_at",cutoff);
    if(error) throw new Error(error.message);
    const list=(pending??[]) as Array<{id:string;currency:string}>;
    if(!list.length) return {count:0};
    const wallet=data.wallet?.trim()||"";
    if(list.some(o=>o.currency==="TON")&&!/^(?:[UEk0][Qf][A-Za-z0-9_-]{46}|-?\d:[a-fA-F0-9]{64})$/.test(wallet))
      throw new Error("Enter a valid TON wallet address to accept all TON offers.");
    let count=0;
    for(const item of list){
      const base={status:"accepted",responded_at:new Date().toISOString()};
      const run=(body:Record<string,unknown>)=>db.from("admin_withdrawal_offers").update(body)
        .eq("id",item.id).eq("telegram_id",user.id).eq("status","pending").select("id").maybeSingle();
      let {data:updated,error:updateError}=await run(wallet&&item.currency==="TON"?{...base,wallet}:base);
      if(missingColumn(updateError)) ({data:updated,error:updateError}=await run(base));
      if(updateError) throw new Error(updateError.message);
      if(updated) count++;
    }
    const who=user.username? `@${esc(String(user.username))}`:esc(String((user as any).first_name??"Player"));
    await notifyOfferAdmins(`🟢 <b>Player accepted all pending withdrawal offers</b>\n\nPlayer: ${who} (<code>${user.id}</code>)\nSection: ${esc(sectionName[data.app_scope])}\nAccepted offers: <b>${count}</b>${wallet? `\nWallet: <code>${esc(wallet)}</code>`:""}\n\nReview the accepted offers in Admin → Payouts and mark them paid after sending payment.`);
    return {count};
  });

export const getPlayerWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1), app_scope:z.enum(["main","arcade","casino","spin","aviator"])}).parse(d))
  .handler(async ({data}) => {
    const user=await verifiedPlayer(data.initData,data.app_scope);
    const cols="id,app_scope,display_username,amount,currency,status,created_at,responded_at,paid_at";
    const list=(c:string)=>db.from("admin_withdrawal_offers").select(c)
      .eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).gte("created_at",new Date(Date.now()-5*60*60*1000).toISOString()).order("created_at",{ascending:false}).limit(500);
    let {data:offers,error}=await list(cols+",wallet,payment_ref");
    if(missingColumn(error)) ({data:offers,error}=await list(cols));
    if(error) throw new Error(error.message);
    return {offers:offers??[]};
  });

export const respondToWithdrawalOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1),offer_id:z.string().uuid(),response:z.enum(["accepted","rejected"]),app_scope:z.enum(["main","arcade","casino","spin","aviator"]),wallet:z.string().trim().max(120).optional()}).parse(d))
  .handler(async ({data}) => {
    const user=await verifiedPlayer(data.initData,data.app_scope);
    const {data:current,error:readError}=await db.from("admin_withdrawal_offers").select("id,currency")
      .eq("id",data.offer_id).eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).eq("status","pending").maybeSingle();
    if(readError) throw new Error(readError.message);
    if(!current) throw new Error("This offer has already been answered or is not assigned to this account.");
    const wallet = data.wallet?.trim() || "";
    if (data.response==="accepted" && current.currency==="TON" && !/^(?:[UEk0][Qf][A-Za-z0-9_-]{46}|-?\d:[a-fA-F0-9]{64})$/.test(wallet))
      throw new Error("Enter a valid TON wallet address so the admin knows where to send the payment.");
    const base:Record<string,unknown>={status:data.response,responded_at:new Date().toISOString()};
    const run=(body:Record<string,unknown>)=>db.from("admin_withdrawal_offers").update(body)
      .eq("id",data.offer_id).eq("telegram_id",user.id).eq("status","pending").select("id,status,display_username,amount,currency,app_scope").maybeSingle();
    let {data:offer,error}=await run(wallet&&data.response==="accepted"?{...base,wallet}:base);
    if(missingColumn(error)) ({data:offer,error}=await run(base));
    if(error) throw new Error(error.message);
    if(!offer) throw new Error("This offer has already been answered or is not assigned to this account.");
    const who = user.username ? `@${esc(String(user.username))}` : esc(String((user as any).first_name ?? "Player"));
    await notifyOfferAdmins(data.response==="accepted"
      ? `🟢 <b>Withdrawal offer accepted</b>\n\nPlayer: ${who} (<code>${user.id}</code>)\nSection: ${esc(sectionName[data.app_scope])}\nUsername: <b>${esc(offer.display_username)}</b>\nAmount: <b>${fmt(Number(offer.amount),offer.currency)}</b>${wallet?`\nWallet: <code>${esc(wallet)}</code>`:""}\n\nAfter sending payment, press Mark paid in Admin → Payouts. Adding a transaction hash or Tonviewer link is optional.`
      : `🔴 <b>Withdrawal offer rejected</b>\n\nPlayer: ${who} (<code>${user.id}</code>)\nUsername: ${esc(offer.display_username)} — ${fmt(Number(offer.amount),offer.currency)}`);
    return {offer};
  });
