"use strict";
const $ = selector => document.querySelector(selector);
const page = $("#page");
const dialog = $("#editor").closest("dialog");
const form = $("#editor");
const authScreen = $("#auth-screen");
let authState = {csrfToken:"",user:null};

const groups = {
  OVERVIEW:["dashboard"],
  "EVACUATION CENTERS":["centers","capacity","map"],
  EVACUEES:["register","families","attendance","missing"],
  OPERATIONS:["operations","teams","vehicles","routes"],
  "RESPONSE & SUPPLIES":["incidents","supplies","medical","transfers"],
  RECORDS:["evacuees","users","reports"]
};
const oversightGroups = {
  OVERVIEW:["dashboard","reports"],
  MONITORING:["centers","capacity","map"],
  EVACUEES:["evacuees","families","attendance","missing"],
  OPERATIONS:groups.OPERATIONS,
  "RESPONSE & SUPPLIES":["incidents","supplies","transfers"],
  ADMINISTRATION:["barangays","admins","users","activity"]
};
function moduleTitle(key) {
  const labels = canCreateAdmin()
    ? {dashboard:"City Dashboard",centers:"Center Monitoring",families:"Families",attendance:"Attendance",reports:"Citywide Reports"}
    : authState.user?.role==="Admin"
      ? {dashboard:"Barangay Dashboard",users:"Personnel Management",reports:"Barangay Reports"}
      : {};
  return key==="dashboard" ? dashboardProfile().title : labels[key] || modules[key][0];
};
const canAddRecord = key => {
  if(!canWriteModule(key) || key==="users") return false;
  const subtype = authState.user?.subtype;
  return !(
    (subtype==="Evacuation Center Personnel" && key==="centers") ||
    (subtype==="Rescue Team" && key==="transfers") ||
    (subtype==="Driver" && ["vehicles","transfers"].includes(key))
  );
};
let current = "dashboard";
function capacityAlerts() {
  return modules.centers[3].filter(([, ,limit,count])=>count>=limit*0.8)
    .sort((a,b)=>b[3]/b[2]-a[3]/a[2])
    .map(([center,,limit,count])=>{
      const ratio=count/limit;
      return [center, (ratio>=1?"Full":ratio>=0.95?"Critical":"Near capacity")+" ? "+count+" of "+limit,
        Math.floor(ratio*100)+"%",ratio>=0.95?"#d90011":"#ed9200"];
    });
}
let activity = [];
const identities = {};
let dashboardCounts = null;
let barangayOptions = [];
const canManageUsers = () => ["Super Admin","Admin"].includes(authState.user?.role);
const canCreateAdmin = () => authState.user?.role === "Super Admin";
const userReadableModules = {
  "Registration Officer":["centers","register","evacuees","families","attendance"],
  "Evacuation Center Personnel":["centers","operations","supplies"],
  "Rescue Team":["centers","teams","routes","incidents","transfers"],
  "Driver":["centers","vehicles","routes","transfers"],
  "Medical Personnel":["centers","medical"],
  "Evacuee":["centers","incidents","missing"],
  "Public User":["centers"]
};
const userWritableModules = {
  "Registration Officer":["evacuees","families","attendance"],
  "Evacuation Center Personnel":["centers","operations","supplies"],
  "Rescue Team":["incidents","transfers"],
  "Driver":["vehicles","transfers"],
  "Medical Personnel":["medical"],
  "Evacuee":["incidents","missing"],
  "Public User":[]
};
const editableModules = new Set([
  "centers","evacuees","families","attendance","missing","operations",
  "teams","vehicles","routes","incidents","supplies","medical","transfers"
]);
const canReadModule = key => {
  const role = authState.user?.role;
  return (role === "Super Admin" && Object.values(oversightGroups).some(ids=>ids.includes(key))) ||
    (role === "Admin" && Object.values(groups).some(ids=>ids.includes(key))) ||
    (role === "User" && (
      (userReadableModules[authState.user?.subtype] || ["centers"]).includes(key) ||
      ["dashboard","capacity","map"].includes(key)
    ));
};
const canWriteModule = key => {
  const role = authState.user?.role;
  return (key === "users" && canManageUsers()) ||
    (role === "Admin" && editableModules.has(key)) ||
    (role === "User" && (userWritableModules[authState.user?.subtype] || []).includes(key));
};
async function synchronize(change) {
  const response = await fetch("api.php", change ? {
    method:"POST",
    headers:{"Content-Type":"application/json","X-CSRF-Token":authState.csrfToken},
    body:JSON.stringify(change)
  } : {});
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error);
    error.status = response.status;
    throw error;
  }
  applySnapshot(result);
}
function applySnapshot(result) {
  dataVersion = result.version || "";
  dashboardCounts = result.summary || null;
  for (const key of Object.keys(modules)) {
    delete identities[key];
    if (modules[key].length > 3) modules[key][3] = [];
  }
  for (const [key,rows] of Object.entries(result.records)) {
    if(key==="evacuees") rows.forEach(row=>row[6]=Number(row[6])?"Checked in":"Not checked in");
    identities[key] = rows.map(([id,revision])=>({id,revision}));
    modules[key][3] = rows.map(row=>row.slice(2).map(value=>value??""));
  }
  barangayOptions = result.barangays || [];
  activityEntries = result.activity;
  activity = activityEntries.map(entry=>[
    modules[entry.section]?.[0] || entry.section,
    [entry.actor_username,entry.description||entry.action].filter(Boolean).join(" - "),
    activityDate(entry).toLocaleString(),"#179345"
  ]);
}
const escapeText = value => String(value).replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);

async function refreshAuthState() {
  const response = await fetch("auth.php", {headers:{Accept:"application/json"}});
  const result = await response.json();
  if(!response.ok) throw new Error(result.error||"Could not check the sign-in status.");
  authState = {csrfToken:result.csrfToken,user:result.authenticated?result.user:null};
}
function showLanding(message="") {
  dataVersion="";
  activityEntries=[];
  activity=[];
  refreshActivityTable=null;
  window.onhashchange = null;
  document.title = "T.U.L.O.N.G. | EMS Malabon";
  $("#portal-status").textContent = message;
  document.body.classList.remove("authenticated");
  document.body.classList.add("auth-pending");
}
document.querySelectorAll("[data-access]").forEach(button=>{
  button.onclick = ()=>renderAuth(button.dataset.access);
});
authScreen.onclose = ()=>{ if(!authScreen.open) authScreen.replaceChildren(); };
const passwordIcon = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
  '<path d="M2 12Q6 5 12 5T22 12Q18 19 12 19T2 12Z"/><circle cx="12" cy="12" r="3"/>'+
  '<path class="eye-slash" d="M3 3L21 21"/></svg>';

function renderAuth(mode,message="") {
  showLanding();
  const registering = mode==="register";
  authScreen.innerHTML = `<div class="auth-card">
    <button type="button" class="auth-close" aria-label="Close window">&times;</button>
    <div class="auth-art">
    <div class="auth-brand"><span class="brand-mark" aria-hidden="true">T</span>
      <div><b>T.U.L.O.N.G.</b><small>EMS Malabon</small></div></div>
    <img src="city.svg" alt="">
    </div>
    <div class="auth-content">
    <h1 id="auth-title">${registering?"Create your account":"Welcome back"}</h1>
    <p class="auth-description">${registering?"Register to access the local EMS workspace.":"Sign in to continue to the EMS workspace."}</p>
    <p class="auth-error" role="alert">${escapeText(message)}</p>
    <form id="auth-form" class="${registering?"auth-register":"auth-login"}">
      ${registering?'<label>Full name<input name="name" type="text" maxlength="70" autocomplete="name" required></label>':""}
      <label for="auth-username">Username
      <input id="auth-username" name="username" type="text" minlength="3" maxlength="32"
        pattern="[A-Za-z0-9._\\-]{3,32}" title="Use 3-32 letters, numbers, dots, dashes, or underscores."
        autocomplete="username" required></label>
      <div><label for="auth-password">Password</label>
      <div class="auth-password">
        <input id="auth-password" name="password" type="password" autocomplete="${registering?"new-password":"current-password"}"
          ${registering?'minlength="12" maxlength="72"':""} required>
        <button class="auth-password-toggle" type="button" aria-controls="auth-password"
          aria-label="Show password" aria-pressed="false">${passwordIcon}</button>
      </div></div>
      ${registering?`<div><label for="auth-confirm-password">Confirm password</label><div class="auth-password"><input id="auth-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="72" required><button class="auth-password-toggle" type="button" aria-controls="auth-confirm-password" aria-label="Show password" aria-pressed="false">${passwordIcon}</button></div></div>`:""}
      ${!registering?'<label class="auth-remember"><input name="rememberMe" type="checkbox"> Remember me</label>':""}
      ${registering?'<small class="auth-hint">Username: 3-32 characters. Password: at least 12 characters, up to 72 bytes.</small>':""}
      <button class="red auth-submit" type="submit">${registering?"Create account":"Sign in"}</button>
    </form>
    ${!registering?'<details class="auth-switch"><summary>Forgot password?</summary><p>Email recovery is not available yet. Password resets are temporarily disabled.</p></details>':""}
    <p class="auth-switch">${registering?"Already have an account?":"New to T.U.L.O.N.G.?"}
      <button type="button" data-auth-mode="${registering?"login":"register"}">${registering?"Sign in":"Create an account"}</button>
    </p>
    </div>
  </div>`;
  authScreen.querySelector(".auth-close").onclick = ()=>authScreen.close();
  if(!authScreen.open) authScreen.showModal();
  authScreen.scrollTop = 0;
  authScreen.querySelector("input").focus({preventScroll:true});
  authScreen.querySelectorAll("[data-auth-mode]").forEach(button=>{
    button.onclick = ()=>renderAuth(button.dataset.authMode);
  });
  authScreen.querySelectorAll(".auth-password-toggle").forEach(toggle=>{
    toggle.onclick = ()=>{
      const input = toggle.parentElement.querySelector("input");
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      toggle.setAttribute("aria-label",`${visible?"Hide":"Show"} password`);
      toggle.setAttribute("aria-pressed",String(visible));
    };
  });
  if(registering) {
    const password = authScreen.querySelector("#auth-password");
    const confirmation = authScreen.querySelector("#auth-confirm-password");
    const validatePasswords = ()=>{
      const characters = Array.from(password.value).length;
      const bytes = new TextEncoder().encode(password.value).length;
      password.setCustomValidity(password.value && characters < 12
        ? "Password must contain at least 12 characters."
        : bytes > 72 ? "Password must be no more than 72 bytes long." : "");
      confirmation.setCustomValidity(
        confirmation.value && confirmation.value !== password.value ? "Passwords do not match." : ""
      );
    };
    password.addEventListener("input",validatePasswords);
    confirmation.addEventListener("input",validatePasswords);
  }
  authScreen.querySelector("#auth-form").onsubmit = async event=>{
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const payload = {
      action:mode,
      username:formData.get("username"),
      password:formData.get("password"),
      rememberMe:!registering && formData.get("rememberMe") === "on"
    };
    if(registering) payload.name = formData.get("name");
    if(registering) payload.confirmPassword = formData.get("confirmPassword");
    const submit = event.currentTarget.querySelector(".auth-submit");
    submit.disabled = true;
    try {
      const response = await fetch("auth.php",{
        method:"POST",
        headers:{"Content-Type":"application/json","X-CSRF-Token":authState.csrfToken},
        body:JSON.stringify(payload)
      });
      const result = await response.json();
      if(!response.ok) throw new Error(result.error||"The account request failed.");
      authState = {csrfToken:result.csrfToken,user:result.user};
      await startApplication();
    } catch(error) {
      if(submit.isConnected && authScreen.open) {
        authScreen.querySelector(".auth-error").textContent = error.message;
        submit.disabled = false;
      }
    }
  };
}
async function signOut() {
  const button = $("#logout");
  button.disabled = true;
  try {
    const response = await fetch("auth.php",{
      method:"POST",
      headers:{"Content-Type":"application/json","X-CSRF-Token":authState.csrfToken},
      body:JSON.stringify({action:"logout"})
    });
    const result = await response.json();
    if(!response.ok) throw new Error(result.error||"Could not sign out.");
    await refreshAuthState();
    showLanding("You have signed out.");
  } catch(error) {
    button.disabled = false;
    $(".green").textContent = error.message;
  }
}

function menu(open) {
  document.body.classList.toggle("open",open);
  $("#toggle").setAttribute("aria-expanded",String(open));
  if(open) $("#close").focus();
}
matchMedia("(max-width:1099px)").addEventListener("change",()=>menu(false));
$("#toggle").onclick = () => menu(true);
$("#shade").onclick = $("#close").onclick = () => { menu(false); $("#toggle").focus(); };
document.addEventListener("keydown",event => {
  if(event.key==="Escape" && document.body.classList.contains("open")) $("#close").click();
});
$("nav").onclick = event => {
  const button = event.target.closest("button");
  if(button) { menu(false); location.hash = button.dataset.id; }
};


const roleDashboards = {
  "Super Admin": {
    title:"City Dashboard", metrics:["areas","centers","people","medical"],
    links:["barangays","admins","users","reports","activity"], map:true
  },
  Admin: {
    title:"Barangay Dashboard", metrics:["registered","people","free","incidents"],
    links:["register","centers","users","reports","incidents"], map:true
  },
  "Registration Officer": {
    title:"Registration Dashboard", metrics:["registered","families","attendance","free"],
    links:["register","attendance","families","evacuees"],
    summary:["Registrations by center","evacuees",3]
  },
  "Evacuation Center Personnel": {
    title:"Center Operations", metrics:["people","free","operations","emptyStock"],
    links:["centers","supplies","operations","capacity"],
    summary:["Supply records by center","supplies",2]
  },
  "Rescue Team": {
    title:"Rescue Dashboard", metrics:["incidents","openTransfers","teams","routes"],
    links:["incidents","transfers","teams","routes","map"], map:true,
    summary:["Incident reports by status","incidents",2]
  },
  Driver: {
    title:"Driver Dashboard", metrics:["openTransfers","vehicles","routes","free"],
    links:["transfers","vehicles","routes","map"], map:true,
    summary:["Vehicles by status","vehicles",2]
  },
  "Medical Personnel": {
    title:"Medical Dashboard", metrics:["medical","caseCenters","people","free"],
    links:["medical","centers","map"],
    summary:["Medical cases by priority","medical",2]
  },
  Evacuee: {
    title:"Evacuee Dashboard", metrics:["free","available","centers","full"],
    links:["map","centers","incidents","missing"], map:true
  },
  "Public User": {
    title:"Find an evacuation center", metrics:["available","free","centers","capacity"],
    links:["map","capacity","centers"], map:true
  }
};
function dashboardProfile() {
  const user = authState.user;
  return roleDashboards[user.role==="User" ? user.subtype : user.role] || roleDashboards["Public User"];
}

function dashboardMetrics(profile) {
  const rows = key => canReadModule(key) ? modules[key][3] || [] : [];
  const centers = rows("centers");
  const total = centers.reduce((sum,row)=>sum+Number(row[2]),0);
  const people = centers.reduce((sum,row)=>sum+Number(row[3]),0);
  const full = centers.filter(row=>Number(row[3])>=Number(row[2])).length;
  const metrics = {
    areas:["Barangays",barangayOptions.length,"barangays"],
    centers:["Centers",centers.length,"centers"],
    available:["Centers with space",centers.length-full,"capacity"],
    capacity:["Total capacity",total,"capacity"],
    people:["Current occupants",people,"capacity"],
    free:["Available spaces",total-people,"capacity"],
    full:["Full centers",full,"capacity"],
    registered:["Registered evacuees",rows("evacuees").length,"evacuees"],
    families:["Registered families",rows("families").length,"families"],
    attendance:["Attendance entries",rows("attendance").length,"attendance"],
    medical:["Medical cases",canCreateAdmin()?dashboardCounts?.medical??0:rows("medical").length,"medical"],
    caseCenters:["Centers with cases",new Set(rows("medical").map(row=>row[1])).size,"medical"],
    openTransfers:["Open transfers",rows("transfers").filter(row=>/^(pending|in transit)$/i.test(row[3])).length,"transfers"],
    vehicles:["Vehicles",rows("vehicles").length,"vehicles"],
    routes:["Routes",rows("routes").length,"routes"],
    teams:["Rescue teams",rows("teams").length,"teams"],
    incidents:["Incident reports",rows("incidents").length,"incidents"],
    operations:["Operations",rows("operations").length,"operations"],
    emptyStock:["Out of stock",rows("supplies").filter(row=>Number(row[1])===0).length,"supplies"]
  };
  return '<div class="cards role-cards">'+profile.metrics.map(key=>{
    const [label,count,target] = metrics[key];
    const link = canReadModule(target);
    const content = '<span>'+label+'</span><strong>'+count.toLocaleString()+'</strong>';
    if(key==="medical" && canCreateAdmin()) {
      return '<button type="button" data-medical-summary aria-haspopup="dialog">'+content+
        '<i aria-hidden="true">&nearr;</i></button>';
    }
    return link ? '<a href="#'+target+'">'+content+'<i aria-hidden="true">&nearr;</i></a>' :
      '<div>'+content+'</div>';
  }).join("")+'</div>';
}

function roleSummary([title,key,column]) {
  if(!canReadModule(key)) return "";
  const totals = new Map();
  for(const row of modules[key][3]) {
    const label = row[column] || "Unspecified";
    totals.set(label,(totals.get(label)||0)+1);
  }
  const groups = [...totals].sort((a,b)=>b[1]-a[1]).slice(0,5);
  const lines = groups.map(([label,count])=>
    '<li><span>'+escapeText(label)+'</span><b>'+count+'</b></li>').join("");
  return '<section class="panel role-summary"><h2>'+title+'</h2>'+
    (lines?'<ul>'+lines+'</ul>':'<p class="empty">No records yet.</p>')+
    '<a href="#'+key+'">View all records &rarr;</a></section>';
}

function roleDashboard() {
  const profile = dashboardProfile();
  const labels = {register:"Evacuee registration",centers:canWriteModule("centers")?"Manage centers":"View centers",
    map:"Center map",capacity:"Center capacity",medical:"Medical cases",transfers:"Transfers",
    attendance:"Check-in & check-out",supplies:"Supplies",missing:"Report a missing person",
    users:canCreateAdmin()?"Users":"Personnel",barangays:"Barangays",admins:"Admins"};
  const shortcuts = profile.links.filter(canReadModule).map(key=>
    '<a href="#'+key+'">'+escapeText(labels[key]||moduleTitle(key))+'</a>').join("");
  const summary = profile.summary ? roleSummary(profile.summary) : "";
  const alerts = feed("Capacity alerts",capacityAlerts().slice(0,4),"red",true);
  const history = canCreateAdmin()?feed("Recent activity",activity.slice(0,4),"black",true):"";
  const primary = profile.map ? mapPanel() : summary;
  const side = (profile.map ? summary : "")+alerts+history;
  return dashboardMetrics(profile)+'<div class="role-actions" role="group" aria-label="Quick actions">'+shortcuts+
    '<button data-refresh>Refresh dashboard</button></div><div class="grid">'+primary+'<div class="stack">'+side+'</div></div>'+capacity(4)+
    '<p class="note">Capacity alerts start at 80%. Checks for updates every 5 seconds while this page is active.</p>';
}

function cards(dashboard) {
  const centers = modules.centers[3];
  const total = centers.reduce((sum,r)=>sum+r[2],0);
  const people = centers.reduce((sum,r)=>sum+r[3],0);
  const items = dashboard
    ? [["Total Evacuees",dashboardCounts?.evacuees??modules.evacuees[3].length],["Active Evacuation Centers",centers.length],
       ["Registered Families",dashboardCounts?.families??modules.families[3].length],["Missing Persons",dashboardCounts?.missing??modules.missing[3].length]]
    : [["Total Centers",centers.length],["Total Capacity",total],
       ["Occupants",people],["Available Slots",total-people]];
  if(dashboard && authState.user?.role==="Super Admin") {
    items.push(["Medical Cases",dashboardCounts?.medical??0,modules.medical[1]]);
  }
  const symbols = ["♙","⌂","◎","⌕"];
  return '<div class="cards">'+items.map(([name,value,symbol],i)=>
    `<article><span class="card-symbol" aria-hidden="true">${symbol ?? symbols[i] ?? ""}</span>
     <div>${name}<strong>${value}</strong></div></article>`).join("")+'</div>';
}
function capacity(limit) {
  const rows = modules.centers[3].slice(0,limit).map(([name,area,max,count])=>{
    const ratio = count/max;
    const status = ratio>=1?"Full":ratio>=0.8?"Near full":"Available";
    const percent = Math.floor(100*ratio);
    return `<div class="row"><b>${escapeText(name)}</b>
      <div class="bar"><div style="width:${percent}%;background:${ratio>=.8?"#ba0009":"#878793"}"></div></div>
      <span>${percent}%</span><span class="badge" style="background:${ratio>=1?"#ffd6da":ratio>=.8?"#ffe7bf":"#dff0e5"}">${status}</span></div>`;
  });
  const centerAction = canWriteModule("centers") ? "Edit centers" : "View centers";
  return `<div class="panel capacity"><h3><i class="sprite chart"></i>Evacuation Center Capacity
    <a href="${limit?"#capacity":"#centers"}">${limit?"View all centers":centerAction} →</a></h3>${rows.join("") || '<p class="empty">No centers registered.</p>'}</div>`;
}
let activeMap = null;
let cityMarkers = {};
function mapPanel() {
  const centers = modules.centers[3];
  const canEditCenters = canWriteModule("centers") &&
    !(authState.user?.role==="User" && authState.user?.subtype==="Evacuation Center Personnel");
  const mappedCount = centers.filter(row=>row[4]!=="" && row[5]!=="").length;
  const rows = centers.map((row,index)=>{
    const mapped = row[4]!=="" && row[5]!=="";
    const ratio = row[2] ? row[3]/row[2] : 0;
    const contents = `
      <span class="map-pin" aria-hidden="true">${mapped?index+1:"-"}</span>
      <span class="map-center-info"><b>${escapeText(row[0])}</b>
        <small>${escapeText(row[1])} · ${row[3]}/${row[2]} occupants</small>
        <small>${mapped?Number(row[4]).toFixed(6)+", "+Number(row[5]).toFixed(6):canEditCenters?"Plot on map":"Location unavailable"}</small></span>
      <span class="map-status ${ratio>=1?"full":ratio>=.8?"near":""}">${ratio>=1?"Full":ratio>=.8?"Near full":"Available"}</span>`;
    return mapped || canEditCenters
      ? `<button class="map-center" data-center-map="${index}">${contents}</button>`
      : `<div class="map-center">${contents}</div>`;
  }).join("");
  return `<div class="panel map-panel">
    <div class="map-heading"><div><span class="tag">MALABON, NCR</span><h2>Evacuation centers</h2>
      <p>${centers.length} centers · ${mappedCount} mapped</p></div>
      <a href="https://www.openstreetmap.org/#map=14/14.6680/120.9565" target="_blank" rel="noopener">Open larger map ↗</a>
    </div>
    ${canEditCenters?`<div class="plot-tools" hidden>
      <label>Plot location <select id="plot-center">
        <option value="">Browse map</option>
        <option value="new">+ New center</option>
        ${centers.map(([name,area],i)=>`<option value="${i}">${escapeText(name)} · ${escapeText(area)}</option>`).join("")}
      </select></label>
      <span role="status"></span>
      <button id="plot-cancel" hidden>Cancel</button>
      <button id="map-reset">Show all</button>
    </div>`:'<button id="map-reset">Show all centers</button>'}
    <div class="map-layout"><div id="city-map" class="city-map" role="application" aria-label="Interactive evacuation center map"></div>
      <div class="map-sidebar"><h3>Center locations</h3>
        ${rows||'<p class="empty">No evacuation centers registered yet.</p>'}
        <a class="map-edit" href="#centers">${canEditCenters?"Manage centers and coordinates":"View center records"} →</a>
      </div>
    </div>
    <p class="map-attribution">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></p>
  </div>`;
}
function initializeCityMap() {
  const container = $("#city-map");
  if(!container) return;
  if(typeof L==="undefined") {
    container.innerHTML = '<p class="map-error">The interactive map is unavailable. Check your internet connection and reload.</p>';
    return;
  }
  activeMap = L.map(container,{scrollWheelZoom:current==="map"}).setView([14.6680,120.9565],13);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
  }).addTo(activeMap);
  const located = [];
  modules.centers[3].forEach((row,index)=>{
    if(row[4]==="" || row[5]==="") return;
    const latitude = Number(row[4]);
    const longitude = Number(row[5]);
    if(!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const ratio = row[2] ? row[3]/row[2] : 0;
    const color = ratio>=1?"#ba0009":ratio>=.8?"#ed9200":"#168142";
    const moveAction = canAddRecord("centers") ? '<br><button class="move-center">Move pin</button>' : "";
    const point = latitude.toFixed(6)+", "+longitude.toFixed(6);
    const url = "https://www.openstreetmap.org/?mlat="+latitude+"&mlon="+longitude+"#map=19/"+latitude+"/"+longitude;
    const icon = L.divIcon({
      className:"center-marker",iconSize:[32,40],iconAnchor:[16,40],popupAnchor:[0,-38],
      html:'<span style="--pin-color:'+color+'">'+(index+1)+'</span>'
    });
    const marker = L.marker([latitude,longitude],{icon,title:row[0]}).addTo(activeMap);
    marker.getElement().setAttribute("aria-label",(index+1)+". "+row[0]);
    marker.bindPopup(
      '<b>'+escapeText(row[0])+'</b><br>'+escapeText(row[1])+'<br>'+row[3]+'/'+row[2]+
      ' occupants<br>'+point+'<br><a target="_blank" rel="noopener" href="'+url+'">Open location in OpenStreetMap</a>'+moveAction
    );
    cityMarkers[index] = marker;
    located.push(marker.getLatLng());
  });
  const picker = $("#plot-center");
  if(picker) {
    $(".plot-tools").hidden = false;
    function selectPlot(value) {
      picker.value = value;
      activeMap.closePopup();
      container.classList.toggle("plotting",value!=="");
      $("#plot-cancel").hidden = value==="";
      $(".plot-tools span").textContent = value===""
        ? "Select a center to place a pin."
        : "Click or tap the map, then review and save the location.";
    }
    Object.entries(cityMarkers).forEach(([index,marker])=>{
      marker.on("popupopen",({popup})=>{
        popup.getElement().querySelector(".move-center").onclick = ()=>selectPlot(index);
      });
    });
    picker.onchange = ()=>selectPlot(picker.value);
    $("#plot-cancel").onclick = ()=>selectPlot("");

    activeMap.on("click",({latlng})=>{
      if(picker.value==="") return;
      const index = picker.value==="new"?undefined:Number(picker.value);
      const point = latlng.wrap();
      edit("centers",index,[point.lat.toFixed(6),point.lng.toFixed(6)]);
    });
  }
  function showAll() {
    if(picker) {
      picker.value = "";
      picker.onchange();
    }
    activeMap.closePopup();
    if(located.length) activeMap.fitBounds(L.latLngBounds(located),{
      paddingTopLeft:[32,58],paddingBottomRight:[32,36],maxZoom:19,animate:false
    });
    else activeMap.setView([14.6680,120.9565],13);
  }
  $("#map-reset").onclick = showAll;
  showAll();
  requestAnimationFrame(()=>activeMap && activeMap.invalidateSize());
}
function feed(title,items,style,compact=false) {
  const urgent = style==="red";
  const heading = urgent
    ? '<button data-feed="alerts">View All</button>'
    : '<span class="push">Local</span>';
  const footer = urgent
    ? '<button class="red more" data-feed="alerts">📢　View All Alerts</button>'
    : '<button class="more" data-feed="activity">View more activities →</button>';
  return `<div class="panel feed ${urgent?"urgent":"activity"}">
    <h3 class="${style}">${urgent?"⚠　":""}${title}${compact?heading:""}</h3>`+
    (!items.length ? (urgent?'<p class="empty">No capacity alerts.</p>':'<p class="empty">No saved activity yet.</p>') : items.map(([name,details,time,color])=>`<div class="row">
      <span class="dot" style="background:${color}">${urgent?"":({"#179345":"✓","#266cd8":"i","#ed9200":"♟"})[color]||"●"}</span>
      <div><b>${escapeText(name)}</b><small>${escapeText(details)}</small></div><time>${escapeText(time)}</time></div>`).join("")
    ) + (compact?footer:"")+"</div>";
}
function showMedicalSummary(card) {
  if(!canCreateAdmin()) return;
  form.onsubmit = null;
  form.innerHTML = '<h2>Citywide medical cases</h2>'+
    '<p class="medical-total" role="status"></p>'+
    '<p>This total includes all recorded cases across all barangays, regardless of status. Individual case details are restricted to authorized barangay and medical staff.</p>'+
    '<div class="flex"><button type="button">Close</button><button type="button" class="red push">Refresh total</button></div>';
  const status = form.querySelector("[role=status]");
  const [close,refresh] = form.querySelectorAll("button");
  function display(count) {
    status.textContent = count===0 ? "No medical cases recorded." :
      count.toLocaleString()+(count===1?" recorded case":" recorded cases");
  }
  display(dashboardCounts?.medical ?? 0);
  close.onclick = ()=>dialog.close();
  refresh.onclick = async ()=>{
    refresh.disabled = true;
    status.textContent = "Refreshing total...";
    try {
      const response = await fetch("api.php",{cache:"no-store"});
      if(!response.ok) throw new Error();
      const count = (await response.json()).summary?.medical;
      if(!Number.isSafeInteger(count) || count<0) throw new Error();
      if(!card.isConnected || !status.isConnected || !canCreateAdmin()) return;
      dashboardCounts = {...dashboardCounts,medical:count};
      card.querySelector("strong").textContent = count.toLocaleString();
      display(count);
    } catch {
      status.textContent = "Could not refresh the total. Try again or reload the page.";
    } finally {
      refresh.disabled = false;
    }
  };
  dialog.showModal();
}

function showFeed(urgent) {
  form.onsubmit = null;
  form.innerHTML = (urgent?feed("Capacity alerts",capacityAlerts(),"red"):feed("Activity history",activity,"black"))+
    '<button type="button">Close</button>';
  form.querySelector("button").onclick = ()=>dialog.close();
  dialog.showModal();
}
$("#alerts").onclick = () => showFeed(true);
page.addEventListener("click",event=>{
  if(event.target.closest("[data-refresh]")) return location.reload();
  if(event.target.closest("[data-print]")) return window.print();
  const medicalCard = event.target.closest("[data-medical-summary]");
  if(medicalCard) return showMedicalSummary(medicalCard);
  const button = event.target.closest("[data-feed]");
  if(button?.dataset.feed==="activity") { location.hash="activity"; return; }
  if(button) showFeed(true);
  const centerButton = event.target.closest("[data-center-map]");
  if(!centerButton || !activeMap) return;
  const index = centerButton.dataset.centerMap;
  const marker = cityMarkers[index];
  const picker = $("#plot-center");
  if(picker) {
    picker.value = marker ? "" : index;
    picker.onchange();
  }
  $("#city-map").scrollIntoView({block:"nearest"});
  if(marker) {
    activeMap.setView(marker.getLatLng(),19,{animate:false});
    marker.openPopup();
  }
});
// Shared table and form logic. Changes are committed to MySQL before closing the form.
const createLabels = {
  centers:"Add center",evacuees:"Register evacuee",families:"Register family",
  attendance:"Record attendance",missing:"Report missing person",operations:"Add operation",
  teams:"Add team",vehicles:"Add vehicle",routes:"Add route",incidents:"Report incident",
  supplies:"Add supply",medical:"Add medical case",transfers:"Start transfer"
};
function rowActions(key,row,index) {
  if(key==="transfers" && /^(completed|cancelled)$/i.test(row[3])) return "Closed";
  const label = key==="transfers" || (key==="vehicles" && authState.user.subtype==="Driver")
    ? "Update status" : key==="centers" && authState.user.subtype==="Evacuation Center Personnel"
    ? "Update capacity" : "Edit";
  let buttons = '<button data-index="'+index+'">'+label+'</button>';
  if(key==="evacuees" && canAddRecord("attendance")) {
    buttons += '<button data-attend="'+index+'">'+(row[4]==="Checked in"?"Check out":"Check in")+'</button>';
    if(row[4]==="Checked in" && canAddRecord("transfers") && modules.centers[3].length>1)
      buttons += '<button data-transfer="'+index+'">Transfer</button>';
  }
  return buttons;
}
function records(key) {
  if(key==="missing" && authState.user.subtype==="Evacuee") {
    page.insertAdjacentHTML("beforeend",'<div class="panel toolbar"><p>Submit a missing-person report to your barangay. Reports are private and will not appear here.</p><button class="red" data-add>Submit report</button></div>');
    page.querySelector("[data-add]").onclick=()=>edit(key);
    return;
  }
  const [, ,fields,data] = modules[key];
  const canWrite = canWriteModule(key);
  const canEditRows = canWrite && key!=="attendance" &&
    !(["incidents","missing"].includes(key) && authState.user?.role==="User" &&
      (["Evacuee","Rescue Team"].includes(authState.user?.subtype)));
  const canAdd = canAddRecord(key);
  const section = document.createElement("div");
  section.className = "panel";
  section.innerHTML = `<div class="toolbar"><input type="search" placeholder="Search records" aria-label="Search records">
    ${["admins","barangays"].includes(current)&&canCreateAdmin()?'<button class="red" data-add-admin>+ Add Admin</button>':""}
    ${current==="users"&&canManageUsers()?'<button class="red" data-add-user>+ Add User</button>':""}
    ${key==="reports"?'<button data-print>Print report</button><button class="red" data-excel>Export to Excel</button>':""}
    ${canAdd?`<button class="red" data-add>+ ${createLabels[key]||"Add record"}</button>`:""}</div>
    <div class="scroll"><table><thead><tr>${fields.map(f=>"<th>"+f+"</th>").join("")}${canEditRows?"<th>Actions</th>":""}</tr></thead>
    <tbody></tbody></table></div>`;
  page.append(section);
  const search = section.querySelector("input");
  const body = section.querySelector("tbody");
  function refresh() {
    const term = search.value.trim().toLowerCase();
    const matches = row=>row.join(" ").toLowerCase().includes(term);
    if(key==="reports") {
      const excel=section.querySelector("[data-excel]");
      const rows=data.filter(matches);
      excel.disabled=!rows.length;
      excel.onclick=()=>exportReport(fields,rows);
    }
    body.innerHTML = data.map((row,i)=>{
      if(key==="users" && (current==="admins") !== (row[2]==="Admin")) return "";
      return matches(row)
      ? `<tr>${row.map((v,i)=>`<td data-field="${escapeText(fields[i])}">${escapeText(v)}</td>`).join("")}
        ${canEditRows?`<td>${rowActions(key,row,i)}</td>`:""}</tr>`:"";
    }).join("") ||
      `<tr><td colspan="${fields.length+(canEditRows?1:0)}">No matching records.</td></tr>`;
  }
  search.oninput = refresh;
  const addButton = section.querySelector("[data-add]");
  if(addButton) addButton.onclick = ()=>edit(key);
  const addAdminButton = section.querySelector("[data-add-admin]");
  if(addAdminButton) addAdminButton.onclick = addAdmin;
  const addUserButton = section.querySelector("[data-add-user]");
  if(addUserButton) addUserButton.onclick = addUser;
  if(canEditRows) {
    body.onclick = e=>{
      if(e.target.matches("[data-attend]")) edit("attendance",undefined,undefined,Number(e.target.dataset.attend));
      if(e.target.matches("[data-transfer]")) edit("transfers",undefined,undefined,Number(e.target.dataset.transfer));
      if(e.target.matches("[data-index]")) edit(key,Number(e.target.dataset.index));
    };
  }
  refresh();
}
function barangayList() {
  return `<datalist id="barangay-options">${barangayOptions.map(area=>
    `<option value="${escapeText(area)}">`).join("")}</datalist>`;
}
function addAdmin() {
  if(!canCreateAdmin()) return;
  form.innerHTML = `<h2>Add Admin</h2>
    <p>Create an active Admin account limited to one barangay. Admins can manage operational records and User accounts in that barangay.</p>
    <p role="alert"></p>
    <label>Full name<input name="name" type="text" maxlength="70" autocomplete="name" required></label>
    <label>Username<input name="username" type="text" minlength="3" maxlength="32"
      pattern="[A-Za-z0-9._\\-]{3,32}" title="Use 3-32 letters, numbers, dots, dashes, or underscores."
      autocomplete="username" required></label>
    <label>Assigned barangay<input name="barangay" type="text" maxlength="70" list="barangay-options" required></label>
    ${barangayList()}
    <label>Password<input name="password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
    <label>Confirm password<input name="confirmPassword" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
    <div class="flex"><button type="button" data-cancel>Cancel</button><button class="red push" type="submit">Create Admin</button></div>`;
  const password = form.querySelector('[name="password"]');
  const confirmation = form.querySelector('[name="confirmPassword"]');
  const validate = ()=>{
    const characters = Array.from(password.value).length;
    const bytes = new TextEncoder().encode(password.value).length;
    password.setCustomValidity(password.value && characters < 12
      ? "Password must contain at least 12 characters."
      : bytes > 72 ? "Password must be no more than 72 bytes long." : "");
    confirmation.setCustomValidity(
      confirmation.value && confirmation.value !== password.value ? "Passwords do not match." : ""
    );
  };
  password.addEventListener("input",validate);
  confirmation.addEventListener("input",validate);
  form.querySelector("[data-cancel]").onclick = ()=>dialog.close();
  form.onsubmit = async event=>{
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const values = new FormData(form);
      const response = await fetch("auth.php",{
        method:"POST",
        headers:{"Content-Type":"application/json","X-CSRF-Token":authState.csrfToken},
        body:JSON.stringify({
          action:"createAdmin",
          name:values.get("name"),
          username:values.get("username"),
          barangay:values.get("barangay"),
          password:values.get("password"),
          confirmPassword:values.get("confirmPassword")
        })
      });
      const result = await response.json();
      if(!response.ok) throw new Error(result.error||"Could not create the Admin account.");
      const {id,revision,name,username,role,status} = result.account;
      modules.users[3].push([name,username,role,"Administrator",result.account.barangay,status]);
      if(!barangayOptions.includes(result.account.barangay)) barangayOptions.push(result.account.barangay);
      identities.users.push({id,revision});
      dialog.close();
      render();
    } catch(error) {
      form.querySelector("[role=alert]").textContent = error.message;
      submit.disabled = false;
    }
  };
  dialog.showModal();
}
function addUser() {
  if(!canManageUsers()) return;
  const subtypes = [
    "Registration Officer","Evacuation Center Personnel","Rescue Team",
    "Driver","Medical Personnel","Evacuee","Public User"
  ];
  const isAdmin = authState.user?.role==="Admin";
  const assignedArea = authState.user?.barangay || "";
  form.innerHTML = `<h2>Add User</h2>
    <p>Create an operational account. Public registration continues to create unassigned Public User accounts.</p>
    <p role="alert"></p>
    <label>Full name<input name="name" type="text" maxlength="70" autocomplete="name" required></label>
    <label>Username<input name="username" type="text" minlength="3" maxlength="32"
      pattern="[A-Za-z0-9._\\-]{3,32}" autocomplete="username" required></label>
    <label>User subtype<select name="subtype" required>${subtypes.map(value=>
      `<option value="${value}">${value}</option>`).join("")}</select></label>
    <label>Assigned barangay<input name="barangay" type="text" maxlength="70"
      ${isAdmin?`value="${escapeText(assignedArea)}" readonly`:''} list="barangay-options"></label>
    ${barangayList()}
    <label>Password<input name="password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
    <label>Confirm password<input name="confirmPassword" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
    <div class="flex"><button type="button" data-cancel>Cancel</button><button class="red push" type="submit">Create User</button></div>`;
  const password = form.querySelector('[name="password"]');
  const confirmation = form.querySelector('[name="confirmPassword"]');
  const subtype = form.querySelector('[name="subtype"]');
  const barangay = form.querySelector('[name="barangay"]');
  const validate = ()=>{
    const characters = Array.from(password.value).length;
    const bytes = new TextEncoder().encode(password.value).length;
    password.setCustomValidity(password.value && characters < 12
      ? "Password must contain at least 12 characters."
      : bytes > 72 ? "Password must be no more than 72 bytes long." : "");
    confirmation.setCustomValidity(
      confirmation.value && confirmation.value !== password.value ? "Passwords do not match." : ""
    );
    barangay.required = isAdmin || subtype.value !== "Public User";
  };
  password.addEventListener("input",validate);
  confirmation.addEventListener("input",validate);
  subtype.addEventListener("change",validate);
  validate();
  form.querySelector("[data-cancel]").onclick = ()=>dialog.close();
  form.onsubmit = async event=>{
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const values = new FormData(form);
      const response = await fetch("auth.php",{
        method:"POST",
        headers:{"Content-Type":"application/json","X-CSRF-Token":authState.csrfToken},
        body:JSON.stringify({
          action:"createUser",
          name:values.get("name"),
          username:values.get("username"),
          subtype:values.get("subtype"),
          barangay:values.get("barangay"),
          password:values.get("password"),
          confirmPassword:values.get("confirmPassword")
        })
      });
      const result = await response.json();
      if(!response.ok) throw new Error(result.error||"Could not create the User account.");
      const {id,revision,name,username,role,subtype:userSubtype,barangay:userBarangay,status} = result.account;
      modules.users[3].push([name,username,role,userSubtype,userBarangay,status]);
      identities.users.push({id,revision});
      dialog.close();
      render();
    } catch(error) {
      form.querySelector("[role=alert]").textContent = error.message;
      submit.disabled = false;
    }
  };
  dialog.showModal();
}
function registrationForm(index) {
  const editing = index !== undefined;
  const identity = identities.evacuees[index];
  const [name="",age="",,selected=""] = modules.evacuees[3][index] || [];
  const area = authState.user.barangay || "";
  const centers = modules.centers[3].filter(([,barangay])=>barangay===area);
  const options = centers.map(([center,,capacity,count])=>
    '<option value="'+escapeText(center)+'" '+(selected===center?"selected":"")+'>'+
      escapeText(center)+' ('+Math.max(0,capacity-count)+' spaces available)</option>').join("");
  const notice = !area ? "Ask the Super Admin to assign your barangay." :
    !centers.length ? (canAddRecord("centers")
      ? 'No centers in this barangay. <a href="#centers">Add an evacuation center</a> first.'
      : 'Ask your barangay administrator to add an evacuation center first.') : "";
  const entry = document.createElement("form");
  entry.className = "panel registration";
  entry.innerHTML = `
    <h2>${editing?"Edit evacuee":"Evacuee details"}</h2>
    <p>All fields are required. Registration records a center assignment. Use <a href="#attendance">Check-in &amp; Check-out</a> to update occupancy.</p>
    ${notice?'<p class="registration-notice">'+notice+'</p>':""}
    <div class="registration-fields">
      <label>Full name<input name="fullName" required maxlength="70" placeholder="First, middle and last name" value="${escapeText(name)}"></label>
      <label>Age in years<input name="age" type="number" required min="0" max="120" step="1" placeholder="0 for infants" value="${escapeText(age)}"></label>
      <label>Assigned barangay<input name="barangay" readonly value="${escapeText(area)}"></label>
      <label>Evacuation center<select name="center" required ${notice?"disabled":""}><option value="">Select a center</option>${options}</select></label>
    </div>
    <p role="alert"></p>
    <div class="registration-actions"><a href="#evacuees">View evacuees</a>
      <button class="red" type="submit" ${notice?"disabled":""}>${editing?"Save changes":"Register evacuee"}</button>
    </div>`;
  if(editing) page.querySelector(".hero").nextElementSibling?.remove();
  page.append(entry);
  const fullName = entry.elements.fullName;
  fullName.oninput = ()=>fullName.setCustomValidity("");
  entry.onsubmit = async event=>{
    event.preventDefault();
    const submit = entry.querySelector("button");
    if(submit.disabled) return;
    if(!fullName.value.trim()) {
      fullName.setCustomValidity("Enter the evacuee's full name.");
      fullName.reportValidity();
      return;
    }
    const row = [fullName.value.trim(),entry.elements.age.valueAsNumber,area,entry.elements.center.value];
    submit.disabled = true;
    const errorBox = entry.querySelector("[role=alert]");
    errorBox.textContent = "";
    try {
      await synchronize({key:"evacuees",row,...identity});
      if(entry.isConnected) {
        if(editing) render();
        else location.hash="evacuees";
      }
    } catch(error) {
      errorBox.textContent = error instanceof TypeError ? "Could not confirm save. Check the list before retrying." : error.message;
      submit.disabled = false;
    }
  };
  if(editing) {
    entry.querySelector("a[href='#evacuees']").onclick = event=>{event.preventDefault();render();};
    fullName.focus();
  }
}

function edit(key,index,coordinates,personIndex) {
  if(index===undefined && !canAddRecord(key)) return;
  if(!canWriteModule(key) || (key==="users" && index===undefined)) return;
  if(key==="evacuees") {
    if(index===undefined) location.hash="register/new";
    else registrationForm(index);
    return;
  }
  const [name,,fields,data] = modules[key];
  const values = [...(data[index] || [])];
  if(key==="attendance") {
    const now=new Date();
    values[3]=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,16).replace("T"," ");
  }
  if(key==="transfers" && index===undefined) values[3]="Pending";
  if(coordinates) [values[4],values[5]] = coordinates;
  form.innerHTML = `<h2>${name}</h2><p>Local MySQL · Use fictional information only.</p><p role="alert"></p>`+
    fields.map((f,i)=>{
      if(i===0 && ["attendance","transfers"].includes(key)) {
        if(index!==undefined) return '<label>Evacuee<input readonly value="'+escapeText(values[0])+'"></label>';
        const choices=modules.evacuees[3].map(([person,age,,center,state],n)=>
          key==="transfers" && state!=="Checked in" ? "" :
          '<option value="'+identities.evacuees[n].id+'">'+escapeText(person)+' (#'+identities.evacuees[n].id+', age '+age+', '+escapeText(center)+')</option>');
        return '<label>Evacuee<select required data-person><option value="">Select registered evacuee</option>'+choices.join("")+'</select></label>';
      }
      if((key==="attendance" && i===2) || (key==="transfers" && i===3)) {
        const choices=key==="attendance"?["Check-in","Check-out"]:["Pending","In transit","Completed","Cancelled"];
        return '<label>'+f+'<select required><option value="">Choose '+f+'</option>'+choices.map(option=>
          '<option '+(values[i]===option?"selected":"")+'>'+option+'</option>').join("")+'</select></label>';
      }
      const centerReference = key!=="centers" && ["Center","From","To"].includes(f);
      if(centerReference) {
        const selected = values[i]??"";
        const options = modules.centers[3].map(([center])=>
          `<option value="${escapeText(center)}" ${center===selected?"selected":""}>${escapeText(center)}</option>`).join("");
        const fixed = key==="transfers" && index!==undefined;
        return `<label>${f}<select required ${fixed?"disabled":""}><option value="">Select a center</option>${options}</select></label>`;
      }
      if(key==="users" && ["Role","Status"].includes(f)) {
        const fixedAccount = values[1] === "Super_Admin";
        const options = f==="Role"
          ? fixedAccount ? ["Super Admin"] : authState.user?.role==="Admin" ? ["User"] : ["Admin","User"]
          : fixedAccount ? ["Active"] : ["Active","Inactive"];
        const fixed = fixedAccount || (f==="Role" && authState.user?.role==="Admin");
        return `<label>${f}<select ${fixed?`disabled data-user-${f.toLowerCase()}`:`data-user-${f.toLowerCase()}`} required>${options.map(option=>
          `<option value="${option}" ${option===values[i]?"selected":""}>${option}</option>`).join("")}</select></label>`;
      }
      if(key==="users" && f==="Subtype") {
        const fixedAccount = values[1] === "Super_Admin";
        const options = values[2] === "Admin" || values[2] === "Super Admin"
          ? ["Administrator"]
          : [
              "Registration Officer","Evacuation Center Personnel","Rescue Team",
              "Driver","Medical Personnel","Evacuee","Public User"
            ];
        return `<label>${f}<select data-user-subtype ${fixedAccount?"disabled":""} required>${options.map(option=>
          `<option value="${option}" ${option===values[i]?"selected":""}>${option}</option>`).join("")}</select></label>`;
      }
      if(f==="Barangay") {
        const fixedAccount = key==="users" && values[1] === "Super_Admin";
        const fixedAdminArea = key==="users" && authState.user?.role==="Admin";
        const fixedUserArea = key!=="users" && authState.user?.role!=="Super Admin";
        const required = key!=="users" || values[2]==="Admin" ||
          (values[2]==="User" && values[3]!=="Public User");
        const value = fixedAdminArea ? authState.user?.barangay || "" :
          fixedUserArea ? authState.user?.barangay || "" : values[i]??"";
        return `<label>${f}<input type="text" maxlength="70" list="barangay-options"
          ${required?"required":""} ${fixedAccount||fixedAdminArea||fixedUserArea?"readonly":""}
          value="${escapeText(value)}"></label>${fixedAccount||fixedAdminArea||fixedUserArea?"":barangayList()}`;
      }
      const coordinate = ["Latitude","Longitude"].includes(f);
      const numeric = ["Age","Capacity","Occupants","Quantity","Members"].includes(f);
      const input = coordinate
        ? `type="number" min="${f==="Latitude"?-90:-180}" max="${f==="Latitude"?90:180}" step="any"`
        : numeric ? 'type="number" min="'+(["Capacity","Members"].includes(f)?1:0)+'" step="1" max="1000000"'
        : 'type="text" maxlength="70" pattern=".*\\S.*"';
      const readonly = key==="users" && (f==="Username" || (values[1]==="Super_Admin" && f==="Name"));
      const subtypeReadonly =
        (authState.user?.role==="User" && authState.user?.subtype==="Evacuation Center Personnel" &&
          key==="centers" && !["Capacity","Occupants"].includes(f)) ||
        (authState.user?.role==="User" && authState.user?.subtype==="Driver" &&
          key==="vehicles" && f!=="Status") ||
        (authState.user?.role==="User" &&
          ["Driver","Rescue Team"].includes(authState.user?.subtype) &&
          key==="transfers" && f!=="Status");
      return `<label>${f}<input ${readonly||subtypeReadonly?"readonly":""} ${coordinate?"":"required"} ${input} value="${escapeText(values[i]??"")}"></label>`;
    }).join("")+`<div class="flex"><button type="button">Cancel</button><button class="red push">Save</button></div>`;
  form.querySelector("button").onclick = ()=>dialog.close();
  const personSelect = form.querySelector("[data-person]");
  if(personSelect) {
    const controls = form.querySelectorAll("input,select");
    const choosePerson = ()=>{
      const n = identities.evacuees.findIndex(item=>String(item.id)===personSelect.value);
      const row = modules.evacuees[3][n];
      controls[1].value = row?.[3] || "";
      if(key==="attendance") controls[2].value = !row?"":row[4]==="Checked in"?"Check-out":"Check-in";
      else {
        controls[2].value="";
        for(const option of controls[2].options) option.disabled=!!option.value && option.value===controls[1].value;
      }
      controls[1].disabled=!!row && (key==="transfers" || row[4]==="Checked in");
    };
    personSelect.onchange=choosePerson;
    if(personIndex!==undefined) {
      personSelect.value=String(identities.evacuees[personIndex].id);
      choosePerson();
    }
    const needCenters = key==="transfers" && modules.centers[3].length<2;
    if(needCenters || personSelect.options.length===1) {
      const target=needCenters?"centers":"register";
      form.querySelector("[role=alert]").innerHTML=(needCenters?"Two centers are needed. ":key==="transfers"?"Check in an evacuee first. ":"Register an evacuee first. ")+
        '<a href="#'+target+'">'+moduleTitle(target)+'</a>';
      form.querySelector(".red").disabled=true;
    }
  }
  const identity = identities[key][index];
  if(key==="users") {
    const roleField = form.querySelector("[data-user-role]");
    const subtypeField = form.querySelector("[data-user-subtype]");
    const barangayField = form.querySelector('input[list="barangay-options"]');
    const updateAccountRequirements = ()=>{
      if(!roleField || !subtypeField || !barangayField) return;
      const options = roleField.value==="User"
        ? [
            "Registration Officer","Evacuation Center Personnel","Rescue Team",
            "Driver","Medical Personnel","Evacuee","Public User"
          ] : ["Administrator"];
      if(subtypeField.options.length!==options.length ||
         Array.from(subtypeField.options).some((option,index)=>option.value!==options[index])) {
        subtypeField.innerHTML = options.map(option=>
          `<option value="${option}">${option}</option>`).join("");
      }
      if(!options.includes(subtypeField.value)) subtypeField.value=options[0];
      barangayField.required = roleField.value==="Admin" ||
        (roleField.value==="User" && subtypeField.value!=="Public User");
    };
    if(roleField) roleField.addEventListener("change",updateAccountRequirements);
    if(subtypeField) subtypeField.addEventListener("change",updateAccountRequirements);
    updateAccountRequirements();
  }
  form.onsubmit = async e=>{
    e.preventDefault();
    const inputs = Array.from(form.querySelectorAll("input,select"));
    const row = inputs.map(el=>el.tagName==="INPUT" && el.type==="number"
      ? el.value===""?null:el.valueAsNumber
      : el.value.trim());
    if(key==="centers" && row[3]>row[2]) {
      inputs[3].setCustomValidity("Occupants exceed capacity.");
      inputs[3].reportValidity();
      inputs[3].setCustomValidity("");
      return;
    }
    const submit = form.querySelector(".red");
    submit.disabled = true;
    try {
      const person=form.querySelector("[data-person]");
      await synchronize({key,row,...identity,...(person?{evacueeId:Number(person.value)}:{})});
      if(key==="users") {
        const previousRole = authState.user?.role;
        await refreshAuthState();
        if(!authState.user) {
          dialog.close();
          renderAuth("login","Your account is no longer active. Sign in with an active account.");
          return;
        }
        if(previousRole !== authState.user.role) await synchronize();
      }
    } catch (error) {
      if (submit.isConnected) {
        form.querySelector("[role=alert]").textContent = error instanceof TypeError
          ? "Cannot confirm save. Check the server and refresh before retrying." : error.message;
        submit.disabled = false;
      }
      return;
    }
    if (!submit.isConnected || !dialog.open) return;
    dialog.close();
    render();
    const saved = document.createElement("p");
    saved.className="save-feedback";
    saved.setAttribute("role","status");
    saved.textContent = key==="missing" && authState.user.subtype==="Evacuee" ? "Missing-person report submitted to your barangay." :
      key==="attendance" ? row[2]+" saved." : "Changes saved.";
    page.append(saved);
    setTimeout(()=>saved.remove(),4500);
  };
  dialog.showModal();
}

function render() {
  const creating = location.hash==="#register/new" && canAddRecord("evacuees");
  refreshActivityTable=null;
  const id = creating ? "register" : location.hash.slice(1);
  current = Object.hasOwn(modules,id)?id:"dashboard";
  if(!canReadModule(current)) {
    current = "dashboard";
    location.hash = "dashboard";
  }
  if(activeMap) activeMap.remove();
  activeMap = null;
  cityMarkers = {};
  const title = moduleTitle(current);
  let category;
  const visibleGroups = Object.entries(canCreateAdmin()?oversightGroups:groups)
    .map(([group,ids])=>[group,ids.filter(canReadModule)])
    .filter(([,ids])=>ids.length>0);
  $("nav").innerHTML = visibleGroups.map(([group,ids])=>{
    if(ids.includes(current)) category=group;
    return "<label>"+group+"</label>"+ids.map(key=>{
      const name = moduleTitle(key), icon = modules[key][1];
      const selected = key===current?'class="active" aria-current="page"':"";
      return `<button data-id="${key}" ${selected}><i aria-hidden="true">${icon}</i>${name}</button>`;
    }).join("");
  }).join("");
  document.title = title+" | T.U.L.O.N.G.";
  page.innerHTML = `<div class="hero">
    <div class="tag">${current==="dashboard"?escapeText(canCreateAdmin()?"Citywide":authState.user.barangay||"Center information"):category}</div>
    <h1>${title}</h1></div>`;
  if(current==="dashboard") {
    page.innerHTML += roleDashboard();
  } else if(current==="capacity") page.innerHTML += cards(false)+capacity();
  else if(current==="map") page.innerHTML += mapPanel();
  else if(current==="admins") records("users");
  else if(current==="activity") {
    activityLog();
  } else if(current==="reports") {
    page.innerHTML += cards(true)+cards(false);
    modules.reports[3] = modules.centers[3].map(([name,area,max,count])=>
      [name,area,max,count,Math.max(0,max-count),max?Math.round(count*100/max)+"%":"N/A"]);
    records(current);
  } else if(current==="barangays") {
    page.innerHTML += '<p class="note">Add an admin with a new barangay name to register it. Change assignments in Admin Accounts.</p>';
    modules.barangays[3] = barangayOptions.map(area=>{
      const centers = modules.centers[3].filter(row=>row[1]===area);
      const admins = modules.users[3].filter(row=>row[2]==="Admin" && row[4]===area && row[5]==="Active");
      return [area,admins.map(row=>row[0]).join(", ") || "Unassigned",centers.length,
        centers.reduce((sum,row)=>sum+row[3],0),centers.reduce((sum,row)=>sum+row[2],0)];
    });
    records(current);
  } else if(current==="register") {
    if(creating) registrationForm();
    else records("evacuees");
  } else {
    if(current==="centers") page.innerHTML += cards(false);
    if(canCreateAdmin() && current!=="users") {
      page.innerHTML += '<p class="note">Citywide records · Read only</p>';
    }
    records(current);
  }
  initializeCityMap();
  window.scrollTo(0,0);
}
async function startApplication() {
  authScreen.close();
  document.body.classList.remove("auth-pending");
  document.body.classList.add("authenticated");
  $("#account-name").textContent = authState.user.name;
  $("#account-role").textContent = [
    authState.user.role,
    authState.user.subtype && authState.user.role==="User" ? authState.user.subtype : "",
    authState.user.barangay || ""
  ].filter(Boolean).join(" · ");
  $("#account-link").href = canManageUsers() ? "#users" : "#dashboard";
  $("#logout").disabled = false;
  $("#logout").onclick = signOut;
  try {
    await synchronize();
  } catch (error) {
    if(error.status===401) {
      try {
        await refreshAuthState();
      } catch(refreshError) {
        renderAuth("login",`Your session expired, and its status could not be checked: ${refreshError.message}`);
        return;
      }
      renderAuth("login","Your session expired. Sign in again.");
      return;
    }
    $(".green").textContent = "Disconnected";
    page.innerHTML = '<h2>Connect to MySQL</h2><p>Check that MySQL is running and verify <code>config.php</code>. Reload after the connection is restored.</p>';
    return;
  }
  window.onhashchange = ()=>{dialog.close();menu(false);render();};
  render();
}
async function start() {
  if(location.protocol==="file:") {
    showLanding("Open this application through a local PHP server to sign in.");
    return;
  }
  try {
    await refreshAuthState();
  } catch(error) {
    showLanding(error.message);
    return;
  }
  if(!authState.user) {
    showLanding();
    return;
  }
  await startApplication();
}
start();
