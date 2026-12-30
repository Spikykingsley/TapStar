import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { randomInt, randomUUID } from "node:crypto";
import { requireAdmin } from "./admin.server";
import { verifyInitData } from "./telegram.server";
import { supabaseAdmin as _admin } from "@/integrations/supabase/client.server";

const db = _admin as any;
const scopeSchema = z.enum(["main", "arcade", "casino", "spin", "all"]);
const authSchema = z.object({ initData: z.string().min(1) });
const given = ["Aarav","Amara","Mateo","Sofia","Kai","Hana","Noah","Zara","Luca","Mila","Ravi","Amina","Leo","Nia","Ethan","Yuki","Mariam","Omar","Elena","Kofi","Isla","Theo","Aya","Dario","Lina","Ibrahim","Maya","Kenji","Ada","Rafael","Freya","Samir","Anika","Jonas","Leila","Emil","Tariq","Chloe","Niko","Sana"];
const family = ["Okoro","Mensah","Silva","Tanaka","Khan","Novak","Bello","Costa","Haddad","Kim","Müller","Patel","Diallo","Santos","Yamamoto","Adebayo","Ivanov","Garcia","Nakamura","Ali","Moreau","Ndlovu","Rossi","Chen","Andersson","Rahman","Dlamini","Petrov","Fischer","Osei"];
function makeUsername() {
  const a = given[randomInt(given.length)]!.normalize("NFKD").replace(/[^a-zA-Z]/g,"");
  const b = family[randomInt(family.length)]!.normalize("NFKD").replace(/[^a-zA-Z]/g,"");
  return (a + b + String(randomInt(1000, 10000))).toLowerCase();
}
async function verifiedPlayer(initData:string, app:"main"|"arcade"|"casino"|"spin") {
  if(app==="main") return verifyInitData(initData).user;
  if(app==="arcade") return (await import("./arcade-host.server")).requireUser(initData);
  if(app==="casino") return (await import("./casino-host.server")).requireUser(initData);
  return (await import("./spin-host.server")).requireUser(initData);
}

function makeAmount(min: number, max: number, currency: "TON" | "STARS") {
  const step = currency === "TON" ? 0.5 : 5;
  const lo = Math.ceil(min / step);
  const hi = Math.floor(max / step);
  if (hi < lo) return Number(min.toFixed(2));
  return Number((randomInt(lo, hi + 1) * step).toFixed(2));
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
      lookup("casino_players","tg_id"), lookup("spin_players","tg_id"),
      ...(!numeric ? [
        db.from("profiles").select("telegram_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("arcade_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("casino_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
        db.from("spin_players").select("tg_id,username,first_name").ilike("first_name",`%${term}%`).limit(80),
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
    add(lookups[2].data,"casino","tg_id"); add(lookups[3].data,"spin","tg_id");
    if(!numeric){add(lookups[4].data,"main","telegram_id");add(lookups[5].data,"arcade","tg_id");add(lookups[6].data,"casino","tg_id");add(lookups[7].data,"spin","tg_id");}
    return { users:[...map.values()].sort((a,b)=>a.telegram_id-b.telegram_id).slice(0,80) };
  });

export const adminGenerateWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    initData: z.string(),
    telegram_ids: z.array(z.number().int().positive()).min(1).max(200),
    count: z.number().int().min(1).max(25),
    min_amount: z.number().positive().max(100000000),
    max_amount: z.number().positive().max(100000000),
    currency: z.enum(["TON","STARS"]),
    app_scope: scopeSchema,
  }).refine(x=>x.max_amount>=x.min_amount,{message:"Maximum amount must be at least the minimum."}).refine(x=>x.currency!=="STARS"||x.app_scope==="main",{message:"Stars offers are only supported on TapStar Main."}).parse(d))
  .handler(async ({ data }) => {
    const admin = await requireAdmin(data.initData);
    const batch_id = randomUUID();
    const usedNames = new Set<string>();
    const uniqueName = () => { let name = makeUsername(); while (usedNames.has(name)) name = makeUsername(); usedNames.add(name); return name; };
    const rows = data.telegram_ids.flatMap(telegram_id => Array.from({length:data.count},()=>({
      batch_id, telegram_id, app_scope:data.app_scope, display_username:uniqueName(),
      amount:makeAmount(data.min_amount,data.max_amount,data.currency), min_amount:data.min_amount, max_amount:data.max_amount, currency:data.currency,
      status:"pending", created_by:admin.id,
    })));
    const { data: inserted, error } = await db.from("admin_withdrawal_offers").insert(rows).select("*");
    if (error) throw new Error(error.message);
    return { batch_id, offers: inserted ?? [] };
  });

export const adminListWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => authSchema.parse(d))
  .handler(async ({ data }) => {
    await requireAdmin(data.initData);
    const { data: offers, error } = await db.from("admin_withdrawal_offers").select("*").order("created_at",{ascending:false}).limit(300);
    if (error) throw new Error(error.message);
    return { offers: offers ?? [] };
  });

export const adminEditWithdrawalOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    initData:z.string(), id:z.string().uuid(), change:z.enum(["username","amount","paid"]), amount:z.number().positive().max(100000000).optional()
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
    let q=db.from("admin_withdrawal_offers").update(patch).eq("id",data.id);
    q=data.change==="paid" ? q.eq("status","accepted") : q.eq("status","pending");
    const {data:row,error}=await q.select("*").maybeSingle();
    if(error) throw new Error(error.message);
    if(!row) throw new Error(data.change==="paid" ? "Only accepted offers can be marked paid." : "This offer is no longer pending and cannot be regenerated.");
    return {offer:row};
  });

export const getPlayerWithdrawalOffers = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1), app_scope:z.enum(["main","arcade","casino","spin"])}).parse(d))
  .handler(async ({data}) => {
    const user=await verifiedPlayer(data.initData,data.app_scope);
    const {data:offers,error}=await db.from("admin_withdrawal_offers").select("id,app_scope,display_username,amount,currency,status,created_at,responded_at,paid_at")
      .eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).order("created_at",{ascending:false}).limit(100);
    if(error) throw new Error(error.message);
    return {offers:offers??[]};
  });

export const respondToWithdrawalOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1),offer_id:z.string().uuid(),response:z.enum(["accepted","rejected"]),app_scope:z.enum(["main","arcade","casino","spin"])}).parse(d))
  .handler(async ({data}) => {
    const user=await verifiedPlayer(data.initData,data.app_scope);
    const {data:offer,error}=await db.from("admin_withdrawal_offers").update({status:data.response,responded_at:new Date().toISOString()})
      .eq("id",data.offer_id).eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).eq("status","pending").select("id,status").maybeSingle();
    if(error) throw new Error(error.message);
    if(!offer) throw new Error("This offer has already been answered or is not assigned to this account.");
    return {offer};
  });
