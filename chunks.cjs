// chunks.cjs <dist> <chunkPrefix> [routeId]: static-import closure of a client chunk, minus the route's own closure
const fs=require("fs");const [,,dist,prefix,routeId]=process.argv;const A=dist+"/client/assets/";
const imports=f=>{const s=fs.readFileSync(A+f,"utf8");return [...s.matchAll(/(?:^|[;\n}])\s*import\s*(?:[^"'()]*?from\s*)?["']\.\/([^"']+)["']/g)].map(m=>m[1]);};
const closure=start=>{const seen=new Set();const st=[...start];while(st.length){const f=st.pop();if(seen.has(f))continue;seen.add(f);st.push(...imports(f));}return seen;};
const entry=fs.readdirSync(A).find(f=>f.startsWith(prefix+"-")&&f.endsWith(".js"));const all=closure([entry]);
let have=new Set();if(routeId){const mf=fs.readdirSync(dist+"/server/assets").find(f=>f.startsWith("_tanstack-start-manifest"));const m=new Function(fs.readFileSync(dist+"/server/assets/"+mf,"utf8").replace(/export\s*\{[^}]*\};?/,"")+";return tsrStartManifest()")();
 const parent={};for(const[k,v]of Object.entries(m.routes))for(const c of v.children||[])parent[c]=k;const pre=[];let r=routeId;while(r){for(const p of m.routes[r].preloads||[])pre.push(p.replace("/assets/",""));r=parent[r];}have=closure(pre);}
console.log([...all].filter(f=>!have.has(f)).map(f=>"/assets/"+f).join("\n"));
