// Test-only loopback gateway. Synthetic password login issues signed JWTs;
// every academic REST/RPC request goes to real PostgREST and PostgreSQL RLS.
import {createServer,request} from 'node:http';
import {createHmac} from 'node:crypto';
const secret='local-only-synthetic-jwt-secret-at-least-32-chars';
const users=Object.fromEntries([['admin-a',1],['teacher-a',3],['supervisor-a',4],['legacy-guardian',9]].map(([name,n])=>[`${name}@example.test`,{id:`60000000-0000-4000-8000-${String(n).padStart(12,'0')}`,email:`${name}@example.test`,aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}]));
function token(user){const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600});return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');}
const server=createServer(async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','http://127.0.0.1:5173');res.setHeader('Access-Control-Allow-Headers','authorization,apikey,content-type,x-client-info,prefer,x-supabase-api-version,accept-profile,content-profile,range');res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,DELETE,OPTIONS');
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
 if(req.url.startsWith('/rest/v1/')){const upstream=request({hostname:'127.0.0.1',port:55433,path:req.url.slice('/rest/v1'.length),method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);return;}
 res.setHeader('Content-Type','application/json');
 if(req.url.startsWith('/auth/v1/token')&&req.method==='POST'){let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw);const u=users[input.email];if(!u||input.password!=='Synthetic-QA-only-210'){res.writeHead(400);res.end(JSON.stringify({error:'invalid_grant',error_description:'Invalid test credentials'}));return;}res.end(JSON.stringify({access_token:token(u),token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'synthetic-only',user:u}));return;}
 if(req.url==='/auth/v1/user'){try{const payload=JSON.parse(Buffer.from(req.headers.authorization.split(' ')[1].split('.')[1],'base64url'));const u=Object.values(users).find(x=>x.id===payload.sub);res.end(JSON.stringify(u));}catch{res.writeHead(401);res.end('{}');}return;}
 if(req.url.startsWith('/auth/v1/logout')){res.writeHead(204);res.end();return;}
 res.writeHead(404);res.end('{}');
});
server.listen(55434,'127.0.0.1',()=>console.log('Synthetic authentication gateway ready on loopback 55434'));
