import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  adminSearchOfferUsers, adminGenerateWithdrawalOffers, adminListWithdrawalOffers,
  adminEditWithdrawalOffer, getPlayerWithdrawalOffers, respondToWithdrawalOffer, adminMarkAllAcceptedWithdrawalOffers, respondToAllWithdrawalOffers,
} from "@/lib/manual-withdrawal.functions";

type AppScope = "main" | "arcade" | "casino" | "spin" | "aviator" | "all";
type Currency = "TON" | "STARS";
const appName: Record<string,string> = {main:"TapStar Main",arcade:"Pixel Rush Arcade",casino:"Lucky Verse Casino",spin:"Perfect Spin",aviator:"Aviator",all:"All five sections"};
const money = (n:number,c:string) => c==="TON" ? `${Number(n).toFixed(4).replace(/0+$/,"").replace(/\.$/,"")} TON` : `${Number(n).toLocaleString()} Stars`;

export function AdminWithdrawalOffers({initData}:{initData:string}) {
  const qc=useQueryClient();
  const [search,setSearch]=useState("");
  const [term,setTerm]=useState("");
  const [selected,setSelected]=useState<number[]>([]);
  const [count,setCount]=useState("1");
  const [min,setMin]=useState("0.5");
  const [max,setMax]=useState("10");
  const [currency,setCurrency]=useState<Currency>("TON");
  const [scope,setScope]=useState<AppScope>("all");
  const [payingId,setPayingId]=useState<string|null>(null);
  const [ref,setRef]=useState("");
  const users=useQuery({queryKey:["offer-users",term,initData],queryFn:()=>adminSearchOfferUsers({data:{initData,search:term}}),enabled:!!term});
  const offers=useQuery({queryKey:["admin-withdrawal-offers",initData],queryFn:()=>adminListWithdrawalOffers({data:{initData}}),enabled:!!initData});
  const generate=useMutation({
    mutationFn:()=>adminGenerateWithdrawalOffers({data:{initData,telegram_ids:selected,count:Number(count),min_amount:Number(min),max_amount:Number(max),currency,app_scope:scope}}),
    onSuccess:(r:any)=>{toast.success(`Generated ${r.offers.length} offers. Bot message delivered to ${r.notified} of ${r.players} player(s).`);if(r.notified<r.players)toast.warning("Some players could not be messaged (they may not have started the bot). Copy the offer and send it to them.");setSelected([]);qc.invalidateQueries({queryKey:["admin-withdrawal-offers"]});},
    onError:(e:Error)=>toast.error(e.message),
  });
  const edit=useMutation({
    mutationFn:({id,change,payment_ref}:{id:string;change:"username"|"amount"|"paid";payment_ref?:string})=>adminEditWithdrawalOffer({data:{initData,id,change,...(payment_ref?{payment_ref}:{})}}),
    onSuccess:(r:any,v)=>{if(v.change==="paid"){toast.success(r.refSaved?"Marked paid. The player was told and the payment link was saved.":"Marked paid and the player was told. Run the latest SQL update in Supabase to also save payment links.");setPayingId(null);setRef("");}qc.invalidateQueries({queryKey:["admin-withdrawal-offers"]});},
    onError:(e:Error)=>toast.error(e.message),
  });
  const rows=offers.data?.offers??[];
  const markAll=useMutation({
    mutationFn:()=>adminMarkAllAcceptedWithdrawalOffers({data:{initData}}),
    onSuccess:(r:any)=>{toast.success(`Marked ${r.count} accepted offer(s) as paid.`);qc.invalidateQueries({queryKey:["admin-withdrawal-offers"]});},
    onError:(e:Error)=>toast.error(e.message),
  });

  const counts=useMemo(()=>({pending:rows.filter((x:any)=>x.status==="pending").length,accepted:rows.filter((x:any)=>x.status==="accepted").length,rejected:rows.filter((x:any)=>x.status==="rejected").length,paid:rows.filter((x:any)=>x.status==="paid").length}),[rows]);
  return <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
    <div><h2 className="text-base font-bold">Admin withdrawal username generator</h2><p className="mt-1 text-xs text-muted-foreground">Select Telegram accounts and generate random username and amount offers. Each player gets a bot message and sees the offers in the Wallet tab of the chosen section. You get a bot message when they accept, with the wallet to pay.</p></div>
    <div className="space-y-2">
      <label className="block text-xs font-semibold">Find people by Telegram username, name or ID</label>
      <div className="flex gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>e.key==="Enter"&&setTerm(search.trim())} placeholder="@username or Telegram ID" className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm"/><Button size="sm" onClick={()=>{setSelected([]);setTerm(search.trim());}} disabled={!search.trim()}>Search</Button></div>
      {users.isFetching&&<p className="text-xs text-muted-foreground">Searching accounts…</p>}
      {(users.data?.users??[]).map((u:any)=><label key={u.telegram_id} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"><input type="checkbox" checked={selected.includes(u.telegram_id)} onChange={e=>setSelected(old=>e.target.checked?[...old,u.telegram_id]:old.filter(x=>x!==u.telegram_id))}/><span className="min-w-0 flex-1"><b>{u.first_name||u.username||"Player"}</b><span className="block text-[11px] text-muted-foreground">@{u.username||"—"} · {u.telegram_id}</span></span><span className="text-[10px] text-muted-foreground">{u.apps.join(", ")}</span></label>)}
      {!!users.data?.users?.length&&<div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>setSelected(users.data!.users.map((u:any)=>u.telegram_id))}>Select results</Button><Button size="sm" variant="ghost" onClick={()=>setSelected([])}>Clear</Button></div>}
      {users.data&&!users.data.users.length&&<p className="text-xs text-muted-foreground">No matching account found.</p>}
    </div>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-semibold">Offers per selected account<input type="number" min="1" max="25" value={count} onChange={e=>setCount(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"/></label>
      <label className="text-xs font-semibold">App / withdrawal page<select value={scope} onChange={e=>{const next=e.target.value as AppScope;setScope(next);if(next!=="main")setCurrency("TON");}} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"><option value="all">All five sections</option><option value="main">TapStar Main</option><option value="arcade">Pixel Rush Arcade</option><option value="casino">Lucky Verse Casino</option><option value="spin">Perfect Spin</option><option value="aviator">Aviator</option></select></label>
      <label className="text-xs font-semibold">Minimum amount<input inputMode="decimal" value={min} onChange={e=>setMin(e.target.value)} placeholder="0.5" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"/></label>
      <label className="text-xs font-semibold">Maximum amount<input inputMode="decimal" value={max} onChange={e=>setMax(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"/></label>
      <label className="col-span-2 text-xs font-semibold">Currency<select value={currency} onChange={e=>setCurrency(e.target.value as Currency)} disabled={scope!=="main"} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-60"><option value="TON">TON</option><option value="STARS">Telegram Stars</option></select></label>
    </div>
    {scope!=="main"&&currency==="STARS"&&<p className="text-xs text-amber-600">Stars offers are only available on TapStar Main.</p>}
    <Button className="w-full" disabled={generate.isPending||!selected.length||!(Number(count)>0)||!(Number(min)>=0.5)||!(Number(max)>=Number(min))} onClick={()=>generate.mutate()}>{generate.isPending?"Generating…":`Generate for ${selected.length} selected account(s)`}</Button>
    <div className="grid grid-cols-4 gap-1 text-center">{(["pending","accepted","rejected","paid"] as const).map(k=><div key={k} className="rounded-lg bg-secondary/60 p-2"><b className="block text-lg tabular-nums">{counts[k]}</b><span className="text-[10px] capitalize text-muted-foreground">{k}</span></div>)}</div>
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Generated offers</h3><div className="flex gap-2"><Button size="sm" variant="outline" disabled={markAll.isPending||counts.accepted===0} onClick={()=>{if(confirm(`Mark all ${counts.accepted} accepted offers as paid?`))markAll.mutate();}}>{markAll.isPending?"Saving…":"Mark all accepted paid"}</Button><Button size="sm" variant="secondary" onClick={()=>offers.refetch()}>Refresh</Button></div></div>
      {offers.isPending&&<p className="text-xs text-muted-foreground">Loading offers…</p>}
      {rows.map((o:any)=><article key={o.id} className="space-y-2 rounded-xl border border-border p-3">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-all">{o.display_username}</b><p className="text-sm font-bold text-primary">{money(Number(o.amount),o.currency)}</p><p className="text-[11px] text-muted-foreground">Telegram ID: {o.telegram_id} · {appName[o.app_scope]}</p>{o.wallet&&<p className="mt-1 break-all font-mono text-[11px]">Pay to: {o.wallet}</p>}{o.payment_ref&&<a className="mt-1 block break-all text-[11px] text-primary underline" href={o.payment_ref.startsWith("http")?o.payment_ref:`https://tonviewer.com/transaction/${o.payment_ref}`} target="_blank" rel="noreferrer">Payment: {o.payment_ref}</a>}</div><span className={`rounded-full px-2 py-1 text-[10px] font-bold capitalize ${o.status==="accepted"?"bg-emerald-500/15 text-emerald-600":o.status==="paid"?"bg-blue-500/15 text-blue-600":o.status==="rejected"?"bg-rose-500/15 text-rose-600":"bg-amber-500/15 text-amber-600"}`}>{o.status}</span></div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={()=>{const txt=`TapStar Admin Withdrawal Request\nUsername: ${o.display_username}\nAmount: ${money(Number(o.amount),o.currency)}\nSection: ${appName[o.app_scope]}\nRequest ID: ${o.id}`;if(navigator.clipboard?.writeText)navigator.clipboard.writeText(txt).then(()=>toast.success("Offer copied.")).catch(()=>toast.error("Could not copy offer."));else toast.error("Clipboard is unavailable.");}}>Copy offer</Button>
          {o.status==="pending"&&<><Button size="sm" variant="outline" disabled={edit.isPending} onClick={()=>edit.mutate({id:o.id,change:"username"})}>New username</Button><Button size="sm" variant="outline" disabled={edit.isPending} onClick={()=>edit.mutate({id:o.id,change:"amount"})}>New amount</Button></>}
          {o.status==="accepted"&&payingId!==o.id&&<Button size="sm" onClick={()=>{setPayingId(o.id);setRef("");}}>Mark paid</Button>}
          {o.wallet&&<Button size="sm" variant="outline" onClick={()=>navigator.clipboard?.writeText(o.wallet).then(()=>toast.success("Wallet copied.")).catch(()=>toast.error("Could not copy wallet."))}>Copy wallet</Button>}
        </div>
        {o.status==="accepted"&&payingId===o.id&&<div className="space-y-2 rounded-lg border border-border bg-background/50 p-2">
          <label className="block text-xs font-semibold">TON transaction hash or Tonviewer link (optional)<input value={ref} onChange={e=>setRef(e.target.value.trim())} placeholder="Optional — paste payment hash or link" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"/></label>
          <div className="flex gap-2"><Button size="sm" disabled={edit.isPending} onClick={()=>edit.mutate({id:o.id,change:"paid",...(ref?{payment_ref:ref}:{})})}>{edit.isPending?"Saving…":"Confirm paid"}</Button><Button size="sm" variant="ghost" onClick={()=>setPayingId(null)}>Cancel</Button></div>
          <p className="text-[10px] text-muted-foreground">You can confirm payment without a hash, or add one so the player can view the transaction.</p>
        </div>}
      </article>)}
      {!offers.isPending&&!rows.length&&<p className="text-center text-xs text-muted-foreground">No generated offers yet.</p>}
    </div>
  </section>;
}

const TON_RE=/^[UEk0][Qf][A-Za-z0-9_-]{46}$|^-?[01]:[0-9a-fA-F]{64}$/;
const walletKey:Record<string,string>={main:"main_wallet",arcade:"arcade_wallet",casino:"casino_wallet",spin:"spin_wallet",aviator:"aviator_wallet"};

export function PlayerWithdrawalOffers({initData,app,hideWhenEmpty=false}:{initData:string;app:"main"|"arcade"|"casino"|"spin"|"aviator";hideWhenEmpty?:boolean}) {
  const qc=useQueryClient();
  const [accepting,setAccepting]=useState<string|null>(null);
  const [wallet,setWallet]=useState(()=>{try{return localStorage.getItem(walletKey[app])??"";}catch{return "";}});
  const q=useQuery({queryKey:["player-withdrawal-offers",app,initData],queryFn:()=>getPlayerWithdrawalOffers({data:{initData,app_scope:app}}),enabled:!!initData,refetchInterval:15000});
  const acceptAll=useMutation({
    mutationFn:()=>respondToAllWithdrawalOffers({data:{initData,app_scope:app,...(wallet.trim()?{wallet:wallet.trim()}:{})}}),
    onSuccess:(r:any)=>{toast.success(`Accepted ${r.count} offer(s).`);try{if(wallet.trim())localStorage.setItem(walletKey[app],wallet.trim());}catch{}qc.invalidateQueries({queryKey:["player-withdrawal-offers",app,initData]});},
    onError:(e:Error)=>toast.error(e.message),
  });
  const respond=useMutation({
    mutationFn:({id,response,wallet}:{id:string;response:"accepted"|"rejected";wallet?:string})=>respondToWithdrawalOffer({data:{initData,offer_id:id,response,app_scope:app,...(wallet?{wallet}:{})}}),
    onSuccess:(_r,v)=>{toast.success(v.response==="accepted"?"Accepted. The admin has been told and will send your payment.":"Offer rejected.");if(v.wallet){try{localStorage.setItem(walletKey[app],v.wallet);}catch{}}setAccepting(null);qc.invalidateQueries({queryKey:["player-withdrawal-offers",app,initData]});},
    onError:(e:Error)=>toast.error(e.message),
  });
  if(!initData)return hideWhenEmpty?null:<section className="rounded-2xl border border-amber-400/30 bg-amber-500/5 p-4 text-sm"><b>Admin withdrawal requests</b><p className="mt-1 text-xs text-muted-foreground">Open this wallet inside the Telegram app so your account can be verified.</p></section>;
  if(q.isPending)return hideWhenEmpty?null:<section className="rounded-2xl border border-border bg-card p-4 text-sm"><b>Admin withdrawal requests</b><p className="mt-1 text-xs text-muted-foreground">Checking for offers…</p></section>;
  if(q.isError)return <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm"><b>Could not load admin withdrawal requests</b><p className="mt-1 text-xs text-muted-foreground">{(q.error as Error).message}</p><Button className="mt-2" size="sm" variant="outline" onClick={()=>q.refetch()}>Try again</Button></section>;
  const offers=q.data?.offers??[];
  if(!offers.length&&hideWhenEmpty)return null;
  return <section className="space-y-3 rounded-2xl border border-amber-400/30 bg-amber-500/5 p-4 text-left">
    <div><h3 className="font-bold">Admin withdrawal requests</h3><p className="text-xs text-muted-foreground">Offers are assigned to your Telegram account. You can respond individually or accept all pending offers together.</p></div>
    {!offers.length&&<p className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">No admin withdrawal offers were found for this Telegram account in this section.</p>}
    {offers.some((o:any)=>o.status==="pending")&&<div className="space-y-2 rounded-lg border border-border bg-card p-3">
      {offers.some((o:any)=>o.status==="pending"&&o.currency==="TON")&&<label className="block text-xs font-semibold">TON wallet for all pending TON offers<input value={wallet} onChange={e=>setWallet(e.target.value.trim())} placeholder="UQ… or EQ…" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"/></label>}
      <Button className="w-full" disabled={acceptAll.isPending} onClick={()=>acceptAll.mutate()}>{acceptAll.isPending?"Accepting…":`Accept all ${offers.filter((o:any)=>o.status==="pending").length} pending offers`}</Button>
    </div>}

    {offers.map((o:any)=>{const needsWallet=o.currency==="TON";const valid=TON_RE.test(wallet.trim());const link=o.payment_ref?(o.payment_ref.startsWith("http")?o.payment_ref:`https://tonviewer.com/transaction/${o.payment_ref}`):"";return <article key={o.id} className="rounded-xl border border-border bg-card p-3"><div className="flex items-start justify-between gap-2"><div><p className="text-xs text-muted-foreground">Username</p><b className="break-all">{o.display_username}</b><p className="mt-2 text-xs text-muted-foreground">Offered amount</p><b className="text-lg text-primary">{money(Number(o.amount),o.currency)}</b></div><span className="rounded-full bg-secondary px-2 py-1 text-[10px] capitalize">{o.status}</span></div>
      {o.status==="pending"?(accepting===o.id&&needsWallet?<div className="mt-3 space-y-2"><label className="block text-xs font-semibold">Your TON wallet address<input value={wallet} onChange={e=>setWallet(e.target.value.trim())} placeholder="UQ… or EQ…" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"/></label>{wallet&&!valid&&<p className="text-[11px] text-destructive">That doesn't look like a TON wallet address.</p>}<div className="grid grid-cols-2 gap-2"><Button disabled={respond.isPending||!valid} onClick={()=>respond.mutate({id:o.id,response:"accepted",wallet:wallet.trim()})}>{respond.isPending?"Sending…":"Confirm accept"}</Button><Button variant="outline" onClick={()=>setAccepting(null)}>Back</Button></div></div>
        :<div className="mt-3 grid grid-cols-2 gap-2"><Button disabled={respond.isPending} onClick={()=>needsWallet?setAccepting(o.id):respond.mutate({id:o.id,response:"accepted"})}>Accept</Button><Button variant="destructive" disabled={respond.isPending} onClick={()=>respond.mutate({id:o.id,response:"rejected"})}>Reject</Button></div>)
        :<p className="mt-2 text-xs text-muted-foreground">{o.status==="accepted"?"You accepted this offer. The admin will send the payment and you'll get a bot message when it's paid.":o.status==="paid"?"This offer has been paid.":"You rejected this offer."}{o.status==="paid"&&link&&<> <a className="text-primary underline" href={link} target="_blank" rel="noreferrer">View payment</a></>}</p>}
    </article>;})}
  </section>;
}
