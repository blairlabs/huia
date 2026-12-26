// HTTP/2 + TLS + brotli reverse proxy standing in for Cloudflare: node h2proxy.cjs <listen> <target> <certdir>
const http2=require("http2"),http=require("http"),zlib=require("zlib"),fs=require("fs");
const [,,listen,target,dir]=process.argv;const cache=new Map();
const srv=http2.createSecureServer({key:fs.readFileSync(dir+"/key.pem"),cert:fs.readFileSync(dir+"/cert.pem"),allowHTTP1:true});
srv.on("request",(req,res)=>{
  const headers={};for(const[k,v]of Object.entries(req.headers))if(!k.startsWith(":"))headers[k]=v;
  headers["accept-encoding"]="identity";headers.host="localhost:"+target;
  const p=http.request({host:"localhost",port:+target,path:req.url,method:req.method,headers},up=>{
    const h={...up.headers};for(const k of["connection","transfer-encoding","keep-alive"])delete h[k];
    const ct=h["content-type"]||"";const ok=/text|javascript|json|css|svg|xml|wasm/.test(ct);
    if(!ok||!/br/.test(req.headers["accept-encoding"]||"")){res.writeHead(up.statusCode,h);up.pipe(res);return;}
    delete h["content-length"];h["content-encoding"]="br";
    if(req.url.startsWith("/assets/")){h["cache-control"]="public, max-age=31536000, immutable";const c=[];up.on("data",x=>c.push(x));up.on("end",()=>{let b=cache.get(req.url);if(!b){b=zlib.brotliCompressSync(Buffer.concat(c),{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11}});cache.set(req.url,b);}res.writeHead(up.statusCode,h);res.end(b);});}
    else{res.writeHead(up.statusCode,h);const br=zlib.createBrotliCompress({params:{[zlib.constants.BROTLI_PARAM_QUALITY]:4},flush:zlib.constants.BROTLI_OPERATION_FLUSH});up.pipe(br).pipe(res);}
  });p.on("error",e=>{res.writeHead(502);res.end(String(e));});req.pipe(p);
});srv.listen(+listen,()=>console.log("h2 proxy",listen,"->",target));
