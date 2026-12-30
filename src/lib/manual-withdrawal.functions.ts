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
  return (a + b + String(randomInt(10, 100))).toLowerCase();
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
    const term = data.search.trim();
    if (!term) return { users: [] };
    const numeric = /^\d+$/.test(term);
    const [main, arcade, casino, spin] = await Promise.all([
      db.from("profiles").select("telegram_id,username,first_name").limit(500),
      db.from("arcade_players").select("tg_id,username,first_name").limit(500),
      db.from("casino_players").select("tg_id,username,first_name").limit(500),
      db.from("spin_players").select("tg_id,username,first_name").limit(500),
    ]);
    for (const r of [main, arcade, casino, spin]) if (r.error) throw new Error(r.error.message);
    const map = new Map<number, { telegram_id:number; username:string|null; first_name:string|null; apps:string[] }>();
    const add = (id: unknown, username: unknown, first: unknown, app: string) => {
      const n = Number(id); if (!n) return;
      const u = String(username ?? ""); const f = String(first ?? "");
      if (numeric ? String(n) !== term : !((u.toLowerCase().includes(term.replace(/^@/,"").toLowerCase())) || f.toLowerCase().includes(term.toLowerCase()))) return;
      const old = map.get(n) ?? { telegram_id:n, username:u || null, first_name:f || null, apps:[] };
      if (!old.username && u) old.username=u; if (!old.first_name && f) old.first_name=f;
      if (!old.apps.includes(app)) old.apps.push(app);
      map.set(n,old);
    };
    (main.data ?? []).forEach((x:any)=>add(x.telegram_id,x.username,x.first_name,"main"));
    (arcade.data ?? []).forEach((x:any)=>add(x.tg_id,x.username,x.first_name,"arcade"));
    (casino.data ?? []).forEach((x:any)=>add(x.tg_id,x.username,x.first_name,"casino"));
    (spin.data ?? []).forEach((x:any)=>add(x.tg_id,x.username,x.first_name,"spin"));
    return { users: [...map.values()].sort((a,b)=>a.telegram_id-b.telegram_id).slice(0,80) };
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
  }).refine(x=>x.max_amount>=x.min_amount,{message:"Maximum amount must be at least the minimum."}).parse(d))
  .handler(async ({ data }) => {
    const admin = await requireAdmin(data.initData);
    const batch_id = randomUUID();
    const rows = data.telegram_ids.flatMap(telegram_id => Array.from({length:data.count},()=>({
      batch_id, telegram_id, app_scope:data.app_scope, display_username:makeUsername(),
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
    const patch:any = data.change==="username" ? {display_username:makeUsername()} :
      data.change==="amount" ? (data.amount ? {amount:data.amount} : null) :
      {status:"paid",paid_at:new Date().toISOString()};
    if (data.change==="amount" && !data.amount) {\n      const {data:current,error:readError}=await db.from("admin_withdrawal_offers").select("min_amount,max_amount,currency").eq("id",data.id).eq("status","pending").maybeSingle();\n      if(readError) throw new Error(readError.message);\n      if(!current) throw new Error("This offer is no longer pending.");\n      patch.amount=makeAmount(Number(current.min_amount??1),Number(current.max_amount??1),current.currency);\n    }\n    if (!patch || !Object.keys(patch).length) throw new Error("Enter a valid amount.");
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
    const user=verifyInitData(data.initData).user;
    const {data:offers,error}=await db.from("admin_withdrawal_offers").select("id,app_scope,display_username,amount,currency,status,created_at,responded_at,paid_at")
      .eq("telegram_id",user.id).in("app_scope",[data.app_scope,"all"]).order("created_at",{ascending:false}).limit(100);
    if(error) throw new Error(error.message);
    return {offers:offers??[]};
  });

export const respondToWithdrawalOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({initData:z.string().min(1),offer_id:z.string().uuid(),response:z.enum(["accepted","rejected"])}).parse(d))
  .handler(async ({data}) => {
    const user=verifyInitData(data.initData).user;
    const {data:offer,error}=await db.from("admin_withdrawal_offers").update({status:data.response,responded_at:new Date().toISOString()})
      .eq("id",data.offer_id).eq("telegram_id",user.id).eq("status","pending").select("id,status").maybeSingle();
    if(error) throw new Error(error.message);
    if(!offer) throw new Error("This offer has already been answered or is not assigned to this account.");
    return {offer};
  });
