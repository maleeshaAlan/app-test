"use strict";
const get=id=>document.getElementById(id);
const params=new URLSearchParams(location.hash.slice(1));
history.replaceState(null,"",location.pathname);
const problems={
  setup:"Google sign-in has not been configured on this server. You can still sign in with your StudentHub password.",
  domain:"Open the main StudentHub website to continue. Preview URLs do not support this sign-in.",
  expired:"The sign-in attempt expired. Start again in StudentHub and use the same browser.",
  cancelled:"You cancelled Google sign-in. Return to StudentHub to try again.",
  unverified:"Choose a Google account with a verified email address.",
  conflict:"This email is already linked to a different account. Sign in with the original account.",
  invalid:"Open StudentHub and start a new sign-in.",
  provider:"Google sign-in could not finish. Try again. If this continues, ask the app owner to check the Google client and redirect URI."
};
function explain(title,detail){
  get("heading").textContent=title;
  get("detail").textContent=detail;
}
function openApp(ticket){
  if(!/^[a-zA-Z0-9_-]{43}$/.test(ticket))return explain("Try again",problems.invalid);
  get("confirm").hidden=true;
  explain("Return to StudentHub","Tap below on the phone where you started sign-in. This link is valid for two minutes.");
  const route="signin/complete?ticket="+ticket;
  get("open").href="lk.studenthub.app.v3://"+route;
  get("open").hidden=false;
  get("alt").textContent="Try Android app link";
  get("alt").href="intent://"+route+"#Intent;scheme=lk.studenthub.app.v3;package=lk.studenthub.app.v3;end";
  get("alt").hidden=false;
}
async function linkRequest(password){
  const opts={credentials:"same-origin",cache:"no-store"};
  if(password!==undefined)Object.assign(opts,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password})});
  const r=await fetch("/api/auth/google/link",opts);
  const data=await r.json();
  if(!r.ok)throw Error(data.error||"Sign-in could not be completed.");
  return data;
}
async function confirmLink(){
  try{
    const {email}=await linkRequest();
    explain("Link your account",email+" already has a StudentHub account. Enter its StudentHub password once to keep your existing students and enable Google sign-in. Never enter your Google password here.");
    get("confirm").hidden=false;
    get("submit").disabled=false;
    get("confirm").onsubmit=async event=>{
      event.preventDefault();
      if(get("submit").disabled)return;
      get("submit").disabled=true;
      get("problem").textContent="";
      try{
        const {next}=await linkRequest(get("password").value);
        if(next==="/")location.replace("/");
        else if(next.startsWith("/google.html#ticket="))openApp(next.slice("/google.html#ticket=".length));
        else throw Error("Start sign-in again.");
      } catch(e){get("problem").textContent=e.message;}
      finally{get("password").value="";get("submit").disabled=false;}
    };
  }catch(e){explain("Start sign-in again",e.message);}
}
if(params.has("ticket"))openApp(params.get("ticket"));
else if(params.has("link"))confirmLink();
else explain(params.get("error")==="cancelled"?"Sign-in cancelled":"Could not sign in",Object.hasOwn(problems,params.get("error"))?problems[params.get("error")]:problems.invalid);
