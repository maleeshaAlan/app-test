const {test}=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createApp}=require("../appFactory");
const memory=require("../testHelpers/memoryStore");
test("auth and private CRUD through real HTTP routes",async()=>{
  process.env.JWT_SECRET=crypto.randomBytes(32).toString("hex");
  const store=memory(), server=createApp(store).listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  async function call(method,p,body,token,cookie){
    const headers={"Content-Type":"application/json"};
    if(token)headers.Authorization="Bearer "+token;
    if(cookie)headers.Cookie=cookie;
    const r=await fetch(base+p,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,data:await r.json(),cookie:r.headers.get("set-cookie")};
  }
  try{
    assert.equal((await fetch(base+"/")).status,200);
    assert.equal((await call("GET","/api/health")).data.database,"connected");
    assert.equal((await call("GET","/api/students")).status,401);
    const creds={name:"Alice",email:"alice@example.com",password:"example-password-123",client:"android"};
    const a=await call("POST","/api/auth/register",creds);
    assert.equal(a.status,201);assert.ok(a.data.refreshToken);
    assert.notEqual(store.users[0].passwordHash,creds.password);
    assert.ok(!JSON.stringify(a.data).includes("passwordHash"));
    assert.equal((await call("POST","/api/auth/register",creds)).status,409);
    assert.equal((await call("POST","/api/auth/login",{...creds,password:"wrong"})).status,401);
    const b=await call("POST","/api/auth/register",{...creds,email:"bob@example.com",name:"Bob"});
    assert.equal(b.status,201);
    const row={studentId:"IT001",name:"Test Student",email:"student@example.com",course:"IT",age:22};
    assert.equal((await call("POST","/api/students",{...row,age:0},a.data.accessToken)).status,400);
    const created=await call("POST","/api/students",row,a.data.accessToken);
    assert.equal(created.status,201);
    const id=created.data._id;
    assert.equal((await call("GET","/api/students",undefined,b.data.accessToken)).data.length,0);
    assert.equal((await call("PUT","/api/students/"+id,row,b.data.accessToken)).status,404);
    assert.equal((await call("DELETE","/api/students/"+id,undefined,b.data.accessToken)).status,404);
    assert.equal((await call("PUT","/api/students/"+id,{...row,name:"Updated"},a.data.accessToken)).data.name,"Updated");
    const web=await call("POST","/api/auth/login",{...creds,client:"web"});
    assert.equal(web.status,200);assert.ok(web.cookie.includes("HttpOnly"));assert.ok(web.cookie.includes("SameSite=Strict"));assert.ok(!web.data.refreshToken);
    const cookie=web.cookie.split(";")[0];
    const renewedWeb=await call("POST","/api/auth/refresh",{},undefined,cookie);
    assert.equal(renewedWeb.status,200);
    assert.equal((await call("GET","/api/students",undefined,renewedWeb.data.accessToken)).data[0].name,"Updated");
    assert.equal((await call("DELETE","/api/students/"+id,undefined,web.data.accessToken)).status,200);
    assert.equal((await call("GET","/api/students",undefined,a.data.accessToken)).data.length,0);
    const refreshed=await call("POST","/api/auth/refresh",{refreshToken:a.data.refreshToken});
    assert.equal(refreshed.status,200);
    assert.equal((await call("POST","/api/auth/logout",{refreshToken:a.data.refreshToken})).status,200);
    assert.equal((await call("GET","/api/students",undefined,refreshed.data.accessToken)).status,401);
    assert.equal((await call("POST","/api/auth/refresh",{refreshToken:a.data.refreshToken})).status,401);
    assert.equal((await call("POST","/api/auth/logout",{},undefined,cookie)).status,200);
    assert.equal((await call("POST","/api/auth/refresh",{},undefined,cookie)).status,401);
  }finally{await new Promise(r=>server.close(r));}
});
