import { ConvexHttpClient } from "convex/browser";
import { readFileSync } from "node:fs";
const cfg = JSON.parse(readFileSync(".convex/local/default/config.json","utf8"));
const label = process.argv[2];
const c = new ConvexHttpClient("http://127.0.0.1:45210",{logger:false}); c.setAdminAuth(cfg.adminKey);
const run = (k,p,a)=>c.function(p,undefined,a);
const truth = async (eventId)=>{let cursor=null,sum=0,n=0;for(;;){const r=await run("q","bench:pageSum",{eventId,cursor});sum+=r.sum;n+=r.n;if(r.done)return{sum,n};cursor=r.cursor}};
const mk = async(legacy,pend)=>{const eventId=await run("m","bench:setup",{});for(let i=0;i<legacy;i+=1000)await run("m","bench:legacy",{eventId,n:Math.min(1000,legacy-i)});const tag=label+Math.random().toString(36).slice(2);await run("m","bench:pending",{eventId,n:pend,tag});return{eventId,tag}};
const complete=(tag,i)=>run("m","checkouts/lifecycle:complete",{stripeSessionId:`cs_${tag}_${i}`});
const show=async(name,eventId,extra={})=>{const r=await run("q","benchRead:read",{eventId});const t=await truth(eventId);console.log(JSON.stringify({label,name,...extra,read:r,truth:t,match:r.paidCents===t.sum}))};
// scan sizes
for(const n of [100,1000,3000,9000]){const {eventId,tag}=await mk(n,2);await show(`legacy ${n} before completion`,eventId);const s=performance.now();await complete(tag,0);const ms=Math.round(performance.now()-s);const s2=performance.now();await complete(tag,1);await show(`legacy ${n} after 2 completions`,eventId,{firstMs:ms,secondMs:Math.round(performance.now()-s2)})}
// large documents: 400 x 50 KB = 20 MB, past Convex's 16 MiB transaction read limit
{const eventId=await run("m","bench:setup",{});for(let i=0;i<8;i++)await run("m","bench:legacy",{eventId,n:50,pad:50000});const tag=label+Math.random().toString(36).slice(2);await run("m","bench:pending",{eventId,n:2,tag});for(const i of [0,1]){const s=performance.now();const r=await complete(tag,i);console.log("large completion",r.kind,Math.round(performance.now()-s)+"ms")}
console.log("large read",JSON.stringify(await run("q","benchRead:read",{eventId})));const other=await mk(5,1);await complete(other.tag,0);await show("another event after it",other.eventId)}
// contention: every completion delivered twice, concurrently
for(const [legacy,workers] of [[0,4],[0,8],[1000,8],[0,4],[0,8]]){const N=100;const {eventId,tag}=await mk(legacy,N);const jobs=[];for(let i=0;i<N;i++)jobs.push(i,i);let ok=0,err=0;const errs={};const fails=[];const s=performance.now();
 const w=async()=>{for(;;){const i=jobs.shift();if(i===undefined)return;try{await complete(tag,i);ok++}catch(e){err++;fails.push(i);const k=String(e.message).slice(0,90);errs[k]=(errs[k]??0)+1}}};
 await Promise.all(Array.from({length:workers},w));const secs=(performance.now()-s)/1000;for(const i of fails)await complete(tag,i);
 await show(`contention legacy=${legacy} workers=${workers}`,eventId,{ok,err,okPerSec:+(ok/secs).toFixed(1),errs})}
