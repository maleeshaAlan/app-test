"use strict";
const $=id=>document.getElementById(id);
let access="",user=null,students=[],register=false,editing=null,working=false,refreshing=null,toastTimer;
const jsonHeaders={"Content-Type":"application/json"};
$("google-signin").onclick=()=>{
  if(!working)location.assign("/api/auth/google/start?client=web");
};
raw("/api/auth/google/status").then(data=>{
  $("google-option").hidden=!data.configured;
}).catch(()=>{});
function message(el,text){$(el).textContent=text||"";}
function notice(text){message("toast",text);$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").hidden=true,3000);}
class ApiError extends Error{constructor(status,msg){super(msg);this.status=status;}}
async function raw(path,method="GET",body,token=""){
  const headers={...jsonHeaders};if(token)headers.Authorization="Bearer "+token;
  let response;
  try{response=await fetch(path,{method,headers,credentials:"same-origin",cache:"no-store",body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});}
  catch(e){throw new ApiError(0,"Cannot reach the server. Check your connection.");}
  let data;try{data=await response.json();}catch(e){throw new ApiError(response.status,"Unexpected server response. Check deployment.");}
  if(!response.ok)throw new ApiError(response.status,data.error||"Request failed.");
  return data;
}
async function renew(){
  if(!refreshing)refreshing=raw("/api/auth/refresh","POST",{}).then(r=>{access=r.accessToken;user=r.user;return r;}).finally(()=>refreshing=null);
  return refreshing;
}
async function api(path,method="GET",body){
  try{return await raw(path,method,body,access);}
  catch(e){if(e.status!==401)throw e;}
  try{await renew();}catch(e){if(e.status===401)showAuth("Your session expired. Sign in again.");throw e;}
  return raw(path,method,body,access);
}
function showAuth(msg=""){access="";user=null;students=[];if($("editor").open)$("editor").close();$("dashboard").hidden=true;$("auth-view").hidden=false;message("auth-error",msg);setMode(false);}
function setMode(value){register=value;message("auth-title",value?"Create your account":"Welcome back");message("auth-sub",value?"Start your private student workspace.":"Sign in to your student workspace.");$("name-label").hidden=!value;$("auth-name").required=value;$("auth-password").minLength=value?10:1;$("auth-password").autocomplete=value?"new-password":"current-password";$("password-hint").hidden=!value;message("auth-submit",value?"Create account":"Sign in");message("switch-label",value?"Already have an account?":"New to StudentHub?");message("switch-mode",value?"Sign in":"Create an account");}
$("switch-mode").onclick=()=>{if(!working){setMode(!register);message("auth-error","");}};
function showDashboard(){ $("auth-view").hidden=true;$("dashboard").hidden=false;message("user-name",user.name);message("user-email",user.email);message("user-avatar",initials(user.name));$("search").value="";students=[];render(); }
function busy(value){working=value;for(const id of ["auth-submit","google-signin","switch-mode","add","refresh","logout","save-student","close-editor"])$(id).disabled=value;for(const button of document.querySelectorAll(".row-actions button"))button.disabled=value;}
$("auth-form").onsubmit=async e=>{
  e.preventDefault();if(working)return;busy(true);message("auth-error","");
  try{const r=await raw("/api/auth/"+(register?"register":"login"),"POST",{name:$("auth-name").value,email:$("auth-email").value,password:$("auth-password").value,client:"web"});access=r.accessToken;user=r.user;$("auth-password").value="";showDashboard();await loadStudents();}
  catch(e){message("auth-error",e.message);}finally{busy(false);}
};
function connection(ok){const el=$("connection"),dot=document.createElement("span");dot.className="status-dot "+(ok?"online":"offline");el.replaceChildren(dot,document.createTextNode(ok?"Connected":"Unavailable"));if(ok)message("last-sync","Updated "+new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}));}
async function loadStudents(){try{students=await api("/api/students");connection(true);render();message("dashboard-error","");}catch(e){connection(false);message("dashboard-error",e.message);}}
function initials(name){return name.trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()||"").join("")||"?";}
function element(tag,cls,text){const el=document.createElement(tag);el.className=cls||"";if(text!==undefined)el.textContent=text;return el;}
function render(){message("total",students.length);const q=$("search").value.trim().toLowerCase();const filtered=students.filter(s=>[s.name,s.studentId,s.email,s.course].join(" ").toLowerCase().includes(q));message("count",filtered.length+" of "+students.length+" students");const list=$("records-list");list.replaceChildren();
  if(!filtered.length){list.append(element("div","empty",q?"No matching students.":"No students yet. Add your first student."));return;}
  for(const s of filtered){const row=element("div","student-row"), avatar=element("span","avatar",initials(s.name)),info=element("div","student-info");info.append(element("b","",s.name),element("small","",s.studentId+" · "+s.course));const meta=element("div","row-meta",s.email+" · Age "+s.age);const buttons=element("div","row-actions");const edit=element("button","edit","Edit"),del=element("button","delete","Delete");edit.disabled=working;del.disabled=working;edit.onclick=()=>openEditor(s);del.onclick=()=>remove(s);buttons.append(edit,del);row.append(avatar,info,meta,buttons);list.append(row);}
}
$("search").oninput=render;
$("refresh").onclick=async()=>{if(working)return;busy(true);await loadStudents();busy(false);};
$("add").onclick=()=>openEditor(null);
function openEditor(s){if(working)return;editing=s?._id||null;message("editor-title",s?"Edit student":"Add student");message("editor-error","");for(const key of ["id","name","email","course","age"]){let k=key==="id"?"studentId":key;$("student-"+key).value=s?.[k]??"";}$("editor").showModal();}
$("close-editor").onclick=()=>$("editor").close();
$("editor").addEventListener("cancel",e=>{if(working)e.preventDefault();});
$("student-form").onsubmit=async e=>{e.preventDefault();if(working)return;busy(true);message("editor-error","");try{const data={studentId:$("student-id").value,name:$("student-name").value,email:$("student-email").value,course:$("student-course").value,age:Number($("student-age").value)};await api("/api/students"+(editing?"/"+encodeURIComponent(editing):""),editing?"PUT":"POST",data);$("editor").close();notice("Student saved");await loadStudents();}catch(e){message("editor-error",e.message);}finally{busy(false);}};
async function remove(s){if(working||!confirm("Delete "+s.name+"? This cannot be undone."))return;busy(true);try{await api("/api/students/"+encodeURIComponent(s._id),"DELETE");notice("Student deleted");await loadStudents();}catch(e){message("dashboard-error",e.message);}finally{busy(false);}}
$("logout").onclick=async()=>{if(working)return;busy(true);try{await raw("/api/auth/logout","POST",{});showAuth("Signed out.");}catch(e){message("dashboard-error","Could not sign out. "+e.message);}finally{busy(false);}};
(async()=>{busy(true);try{await renew();showDashboard();await loadStudents();}catch(e){if(e.status!==401)message("auth-error",e.message);}finally{busy(false);}})();
