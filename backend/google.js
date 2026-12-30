"use strict";
// Google OAuth web-server flow for website and Android system browser.
// Google credentials and provider tokens never leave the server.
const crypto = require("node:crypto");
const {secret, error, startSession, verifyPassword, emailValue, passwordValue, limit} = require("./auth");
const sha = value => crypto.createHash("sha256").update(value).digest("base64url");
const random = () => crypto.randomBytes(32).toString("base64url");
const valid = s => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const ROOT = "/api/auth/google";
const CALLBACK = ROOT + "/callback";
const cfg = () => {
  const url = new URL(process.env.APP_ORIGIN || "https://studenthub-v2-12-29.vercel.app");
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:" && !process.env.VERCEL)))
    throw error(503,"Set APP_ORIGIN to the website origin.");
  const id = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const key = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  return {
    id, key, origin:url.origin, redirect:url.origin+CALLBACK,
    enabled:/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(id) && !!key && !key.startsWith("REPLACE_"),
    cookie:{httpOnly:true, secure:url.protocol==="https:", sameSite:"lax", path:ROOT}
  };
};
function getCookie(req,name) {
  const part=(req.get("cookie")||"").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="));
  return part ? part.slice(name.length+1) : "";
}
function flowId(kind, value) {return sha(kind+"|"+value);}
async function put(store, kind, value, data, seconds) {
  await store.addFlow({_id:flowId(kind,value),...data,expiresAt:new Date(Date.now()+seconds*1000)});
}
const take = (store,kind,value) => store.consumeFlow(flowId(kind,value));
const failed = (res, reason) => res.redirect(303,"/google.html#error="+reason);
async function requestGoogle(url,options) {
  const r=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw error(502,"Google sign-in could not be completed.");
  return r.json();
}
// The access token originates only from the code exchange. The authenticated
// UserInfo endpoint supplies the subject and verified email, not a client payload.
async function googleProfile({code,verifier,config}) {
  const result=await requestGoogle("https://oauth2.googleapis.com/token",{
    method:"POST",body:new URLSearchParams({
      code, client_id:config.id, client_secret:config.key, redirect_uri:config.redirect,
      grant_type:"authorization_code", code_verifier:verifier
    })
  });
  if(typeof result.access_token!=="string" || !result.access_token)throw error(401,"Missing provider token.");
  return requestGoogle("https://openidconnect.googleapis.com/v1/userinfo",{
    headers:{Authorization:"Bearer "+result.access_token}
  });
}
async function finish(store, req, res, user, challenge) {
  if(challenge) {
    const ticket=random();
    await put(store,"app",ticket+"|"+challenge,{userId:user._id},120);
    // Fragments do not appear in HTTP requests. A ticket alone cannot start a session.
    return "/google.html#ticket="+ticket;
  }
  await startSession(store,user,req,res,true);
  return "/";
}
function installGoogle(app,store,profileProvider=googleProfile){
  app.get(ROOT+"/status",(req,res)=>{
    let configured=false;
    try{configured=cfg().enabled;}catch{}
    res.json({configured});
  });
  app.get(ROOT+"/start",async(req,res)=>{
    const c=cfg();
    if (!c.enabled)return failed(res,"setup");
    if (req.get("host")!==new URL(c.origin).host)return failed(res,"domain");
    secret();
    const client=req.query.client||"web";
    if(!["web","android"].includes(client))return failed(res,"invalid");
    const challenge=client==="android"?req.query.challenge:null;
    if(client==="android"&&!valid(challenge))return failed(res,"invalid");
    const state=random(), verifier=random();
    await limit(store,req,"google-start",state);
    await put(store,"start",state+"|"+verifier,{challenge},600);
    res.cookie("sh_google_flow",verifier,{...c.cookie,maxAge:600000});
    const params=new URLSearchParams({
      client_id:c.id, redirect_uri:c.redirect, response_type:"code", scope:"openid email profile",
      prompt:"select_account", state, code_challenge:sha(verifier),code_challenge_method:"S256"
    });
    res.redirect(302,"https://accounts.google.com/o/oauth2/v2/auth?"+params);
  });
  app.get(CALLBACK,async(req,res)=>{
    try {
      const c=cfg(), {state,code}=req.query;
      const verifier=getCookie(req,"sh_google_flow");
      if(!c.enabled)return failed(res,"setup");
      if(!valid(state)||!valid(verifier))return failed(res,"expired");
      const flow=await take(store,"start",state+"|"+verifier);
      if(!flow)return failed(res,"expired");
      res.clearCookie("sh_google_flow",c.cookie);
      if(req.query.error)return failed(res,"cancelled");
      if(typeof code!=="string"||!code||code.length>4096)return failed(res,"invalid");
      const profile=await profileProvider({code,verifier,config:c});
      if(profile.email_verified!==true || typeof profile.sub!=="string" || !profile.sub ||
         profile.sub.length>255 || !/^[\x21-\x7e]+$/.test(profile.sub))return failed(res,"unverified");
      const email=emailValue(profile.email), sub=profile.sub;
      let user=await store.findGoogle(sub);
      if(!user){
        const name=(typeof profile.name==="string" && profile.name.trim() || email.split("@")[0]).slice(0,100);
        try {user=await store.addUser({email,name,googleSub:sub});}
        catch(e) {
          if(e.code!==11000)throw e;
          user=await store.findGoogle(sub);
          if(!user) {
            const existing=await store.findUser(email);
            if(!existing || !existing.passwordHash || existing.googleSub)return failed(res,"conflict");
            const pending=random();
            await put(store,"link",pending,{userId:existing._id,email,sub,challenge:flow.challenge},300);
            res.cookie("sh_google_link",pending,{...c.cookie,maxAge:300000});
            return res.redirect(303,"/google.html#link");
          }
        }
      }
      return res.redirect(303,await finish(store,req,res,user,flow.challenge));
    } catch(e) {
      // Never log the callback URL, provider body, tokens, email or secrets.
      console.warn("Google sign-in could not finish",e.name||"Error",Number(e.status)||0);
      return failed(res,"provider");
    }
  });
  async function pendingLink(req) {
    const pending=getCookie(req,"sh_google_link");
    const link=valid(pending)&&await store.peekFlow(flowId("link",pending));
    if(!link)throw error(401,"Link request expired. Start Google sign-in again.");
    return {pending,link};
  }
  app.get(ROOT+"/link",async(req,res)=>{
    const {link}=await pendingLink(req);
    res.json({email:link.email});
  });
  app.post(ROOT+"/link",async(req,res)=>{
    const c=cfg();
    if(req.get("Origin")!==c.origin)throw error(403,"Use the StudentHub website.");
    const {pending,link}=await pendingLink(req);
    const password=passwordValue(req.body?.password,false);
    await limit(store,req,"login",link.email);
    const original=await store.getUser(link.userId);
    if(!original || original.email!==link.email || !await verifyPassword(password,original.passwordHash))
      throw error(401,"StudentHub password is incorrect.");
    if(!await take(store,"link",pending))throw error(401,"Link request expired.");
    res.clearCookie("sh_google_link",c.cookie);
    let user;
    try{user=await store.linkGoogle(link.userId,link.email,link.sub,original.passwordHash);}
    catch(e){if(e.code!==11000)throw e;}
    if(!user)throw error(409,"The account changed. Start Google sign-in again.");
    res.json({next:await finish(store,req,res,user,link.challenge)});
  });
  app.post(ROOT+"/exchange",async(req,res)=>{
    const {ticket,verifier}=req.body||{};
    if(!valid(ticket)||!valid(verifier))throw error(400,"Invalid sign-in request.");
    secret();
    const flow=await take(store,"app",ticket+"|"+sha(verifier));
    const user=flow && await store.getUser(flow.userId);
    if(!user) throw error(401,"Sign-in expired. Tap Continue with Google again.");
    res.json(await startSession(store,user,req,res,false));
  });
}
module.exports={installGoogle, googleProfile};
