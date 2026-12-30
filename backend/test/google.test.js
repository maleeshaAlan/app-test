"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createApp}=require("../appFactory");
const {googleProfile}=require("../google");
const memory=require("../testHelpers/memoryStore");
const random=()=>crypto.randomBytes(32).toString("base64url");
const sha=s=>crypto.createHash("sha256").update(s).digest("base64url");
const root="/api/auth/google";
const record={studentId:"IT001",name:"Sample Person",email:"person@example.org",age:20,course:"IT"};
const googleUser={sub:"101234567890",email_verified:true,email:"Sample@example.org",name:"Sample Learner"};
const cookie=(res,name)=>(res.headers.getSetCookie().find(c=>c.startsWith(name+"="))||"").split(";")[0];
async function environment(t){
  const store=memory();
  let profile=googleUser, last;
  const server=createApp(store,async values=>{last=values;return profile;}).listen(0,"127.0.0.1");
  await new Promise(resolve=>server.on("listening",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base="http://127.0.0.1:"+server.address().port;
  Object.assign(process.env,{JWT_SECRET:random(),GOOGLE_CLIENT_ID:"123-test.apps.googleusercontent.com",GOOGLE_CLIENT_SECRET:random(),APP_ORIGIN:base});
  delete process.env.VERCEL;
  delete process.env.NODE_ENV;
  function call(path,body,headers={}){
    return fetch(base+path,{
      method:body===undefined?"GET":"POST",redirect:"manual",
      headers:{"Content-Type":"application/json",Origin:base,...headers},
      body:body===undefined?undefined:JSON.stringify(body)
    });
  }
  async function start(mobile=false){
    const verifier=random();
    const response=await call(root+"/start?client="+(mobile?"android&challenge="+sha(verifier):"web"));
    assert.equal(response.status,302);
    const location=new URL(response.headers.get("location"));
    assert.equal(location.origin,"https://accounts.google.com");
    const q=location.searchParams;
    assert.equal(q.get("redirect_uri"),base+root+"/callback");
    assert.equal(q.get("code_challenge_method"),"S256");
    assert.ok(!location.href.includes(process.env.GOOGLE_CLIENT_SECRET));
    const browser=cookie(response,"sh_google_flow");
    assert.equal(q.get("code_challenge"),sha(browser.split("=")[1]));
    const state=q.get("state");
    return {state,browser,verifier,callback:(override={})=>call(root+"/callback?state="+(override.state||state)+"&"+(override.end||"code=sample"),undefined,{"Sec-Fetch-Site":"cross-site",Cookie:override.browser||browser})};
  }
  return {store,base,start,call,profile(value){profile=value;},provider:()=>last};
}

test("Google creates once, web session works, Android shares data and tickets are bound and single-use",async t=>{
  const e=await environment(t);
  const a=await e.start();
  const r=await a.callback();
  assert.equal(r.headers.get("location"),"/");
  assert.equal(e.provider().code,"sample");
  assert.equal(e.store.users.length,1);
  assert.equal(e.store.users[0].email,"sample@example.org");
  assert.ok(!e.store.users[0].passwordHash);
  assert.match(r.headers.getSetCookie().find(c=>c.startsWith("sh_refresh=")),/HttpOnly/);
  const web=await (await e.call("/api/auth/refresh",{},{Cookie:cookie(r,"sh_refresh")})).json();
  assert.equal(web.user.id,e.store.users[0]._id);
  assert.equal((await e.call("/api/students",record,{Authorization:"Bearer "+web.accessToken})).status,201);
  assert.equal((await e.call("/api/auth/login",{email:googleUser.email,password:"randompass"})).status,401);
  e.profile({...googleUser,email:"changed@example.org"});
  const app=await e.start(true);
  const out=await app.callback();
  const ticket=out.headers.get("location").split("#ticket=")[1];
  assert.ok(ticket);
  assert.ok(!cookie(out,"sh_refresh"));
  assert.equal((await e.call(root+"/exchange",{ticket,verifier:random()})).status,401);
  const payload={ticket,verifier:app.verifier};
  const result=await Promise.all([e.call(root+"/exchange",payload),e.call(root+"/exchange",payload)]);
  assert.deepEqual(result.map(r=>r.status).sort(),[200,401]);
  const mobile=await result.find(r=>r.status===200).json();
  assert.ok(mobile.refreshToken);
  assert.equal(mobile.user.id,web.user.id);
  assert.equal(e.store.users.length,1);
  const students=await (await e.call("/api/students",undefined,{Authorization:"Bearer "+mobile.accessToken})).json();
  assert.equal(students[0].studentId,record.studentId);
  assert.equal((await e.call(root+"/exchange",payload)).status,401);
});

test("Password account with same email requires proof, keeps its original student records and password",async t=>{
  const e=await environment(t);
  const old={name:"Existing",email:googleUser.email,password:random()};
  const first=await (await e.call("/api/auth/register",old)).json();
  await e.call("/api/students",record,{Authorization:"Bearer "+first.accessToken});
  const app=await e.start(true);
  const r=await app.callback();
  assert.equal(r.headers.get("location"),"/google.html#link");
  assert.equal(e.store.users[0].googleSub,undefined);
  assert.equal(e.store.sessions.length,1);
  const headers={Cookie:cookie(r,"sh_google_link")};
  assert.equal((await (await e.call(root+"/link",undefined,headers)).json()).email,old.email.toLowerCase());
  assert.equal((await e.call(root+"/link",{password:old.password},{...headers,Origin:"https://bad.example"})).status,403);
  assert.equal((await e.call(root+"/link",{password:"wrong"},headers)).status,401);
  assert.equal(e.store.users[0].googleSub,undefined);
  const linked=await (await e.call(root+"/link",{password:old.password},headers)).json();
  const ticket=linked.next.split("#ticket=")[1];
  const user=await (await e.call(root+"/exchange",{ticket,verifier:app.verifier})).json();
  assert.equal(user.user.id,first.user.id);
  assert.equal(e.store.users.length,1);
  assert.equal(e.store.users[0].googleSub,googleUser.sub);
  assert.equal((await e.call(root+"/link",{password:old.password},headers)).status,401);
  assert.equal((await e.call("/api/auth/login",old)).status,200);
  const again=await (await e.start()).callback();
  assert.equal(again.headers.get("location"),"/");
  assert.equal(e.store.students[0].ownerId,user.user.id);
  e.profile({...googleUser,sub:"999"});
  assert.match((await (await e.start()).callback()).headers.get("location"),/error=conflict/);
});

test("OAuth state, cookie binding, callback replay, cancellation, expiry, unverified identity and disabled Google",async t=>{
  const e=await environment(t);
  const first=await e.start();
  const expired=async response=>assert.match(response.headers.get("location"),/error=expired/);
  await expired(await first.callback({state:random()}));
  await expired(await first.callback({browser:"sh_google_flow="+random()}));
  assert.equal(e.provider(),undefined);
  assert.match((await first.callback({end:"error=access_denied"})).headers.get("location"),/error=cancelled/);
  await expired(await first.callback());
  e.profile({...googleUser,email_verified:false});
  assert.match((await (await e.start()).callback()).headers.get("location"),/error=unverified/);
  assert.equal(e.store.users.length,0);
  e.profile(googleUser);
  const app=await e.start(true);
  const ticket=(await app.callback()).headers.get("location").split("#ticket=")[1];
  for(const f of e.store.flows.values())f.expiresAt=new Date(0);
  assert.equal((await e.call(root+"/exchange",{ticket,verifier:app.verifier})).status,401);
  delete process.env.GOOGLE_CLIENT_SECRET;
  assert.equal((await (await e.call(root+"/status")).json()).configured,false);
  assert.match((await e.call(root+"/start")).headers.get("location"),/error=setup/);
  assert.equal((await e.call(root+"/exchange",{email:googleUser.email})).status,400);
  assert.equal((await e.call("/api/students")).status,401);
});

test("Provider exchange uses Google token + authenticated UserInfo endpoints, with PKCE",async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original;});
  const config={id:"client",key:random(),redirect:"https://example.org/callback"};
  const verifier=random();
  let calls=0;
  global.fetch=async(url,opts)=>{
    assert.equal(opts.redirect,"error");
    if(++calls===1){
      assert.equal(url,"https://oauth2.googleapis.com/token");
      assert.equal(opts.body.get("code_verifier"),verifier);
      assert.equal(opts.body.get("client_secret"),config.key);
      assert.equal(opts.body.get("redirect_uri"),config.redirect);
      assert.equal(opts.body.get("code"),"sample");
      return Response.json({access_token:"short-lived"});
    }
    assert.equal(url,"https://openidconnect.googleapis.com/v1/userinfo");
    assert.equal(opts.headers.Authorization,"Bearer short-lived");
    return Response.json(googleUser);
  };
  assert.deepEqual(await googleProfile({code:"sample",verifier,config}),googleUser);
  assert.equal(calls,2);
});
