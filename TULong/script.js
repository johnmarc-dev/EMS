"use strict";
const $ = selector => document.querySelector(selector);
const page = $("#page");
const dialog = $("dialog");
const form = $("#editor");
const authScreen = $("#auth-screen");
let authState = {csrfToken:"",user:null};

const groups = {
  OVERVIEW:["dashboard"],
  "EVACUATION CENTERS":["centers","capacity","map"],
  EVACUEES:["register","families","attendance","missing"],
  OPERATIONS:["operations","teams","vehicles","routes"],
  "RESPONSE & SUPPLIES":["incidents","supplies","medical","transfers"],
  RECORDS:["evacuees","users"]
};
let current = "dashboard";
const alerts = [
  ["Flood Emergency","Sample alert for Malabon","10:32","#d90011"],
  ["Evacuation Center Near Full","Review shelter occupancy","09:45","#ed9200"],
  ["Evacuation Route Updated","Review route records","09:20","#d90011"]
];
let activity = [];
const identities = {};
const canManageUsers = () => authState.user?.role === "Super Admin";
const canWriteModule = key => canManageUsers() ||
  (authState.user?.role === "Admin" && key !== "users");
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
  for (const [key,rows] of Object.entries(result.records)) {
    identities[key] = rows.map(([id,revision])=>({id,revision}));
    modules[key][3] = rows.map(row=>row.slice(2).map(value=>value??""));
  }
  activity = result.activity.map(({section,action,saved_at})=>[
    modules[section][0],action,
    new Date(saved_at.replace(" ","T")+"Z").toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}),
    "#179345"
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
function renderAuth(mode,message="") {
  document.body.classList.remove("authenticated");
  document.body.classList.add("auth-pending");
  const registering = mode==="register";
  authScreen.innerHTML = `<div class="auth-card">
    <div class="auth-brand"><span class="brand-mark" aria-hidden="true">T</span>
      <div><b>T.U.L.O.N.G.</b><small>EMS Malabon</small></div></div>
    <p class="auth-kicker">EMERGENCY MANAGEMENT SYSTEM</p>
    <h1>${registering?"Create your account":"Welcome back"}</h1>
    <p class="auth-description">${registering?"Register to access the local EMS workspace.":"Sign in to continue to the EMS workspace."}</p>
    <p class="auth-error" role="alert">${escapeText(message)}</p>
    <form id="auth-form">
      ${registering?'<label>Full name<input name="name" type="text" maxlength="70" autocomplete="name" required></label>':""}
      <label>Username<input name="username" type="text" minlength="3" maxlength="32"
        autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="${registering?"new-password":"current-password"}"
        ${registering?'minlength="12" maxlength="72"':""} required></label>
      ${registering?'<label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></label>':""}
      ${registering?'<small class="auth-hint">Username: 3-32 letters, numbers, dots, dashes, or underscores. Password: 12-72 characters. New accounts are regular users.</small>':""}
      <button class="red auth-submit" type="submit">${registering?"Create account":"Sign in"}</button>
    </form>
    <p class="auth-switch">${registering?"Already have an account?":"New to T.U.L.O.N.G.?"}
      <button type="button" data-auth-mode="${registering?"login":"register"}">${registering?"Sign in":"Create an account"}</button>
    </p>
  </div>`;
  authScreen.querySelector("[data-auth-mode]").onclick = event=>renderAuth(event.currentTarget.dataset.authMode);
  authScreen.querySelector("#auth-form").onsubmit = async event=>{
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const payload = {
      action:mode,
      username:formData.get("username"),
      password:formData.get("password")
    };
    if(registering) {
      payload.name = formData.get("name");
      payload.confirmPassword = formData.get("confirmPassword");
    }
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
      renderAuth(mode,error.message);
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
    renderAuth("login","You have signed out.");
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

function cards(dashboard) {
  const centers = modules.centers[3];
  const total = centers.reduce((sum,r)=>sum+r[2],0);
  const people = centers.reduce((sum,r)=>sum+r[3],0);
  const items = dashboard
    ? [["Total Evacuees",modules.evacuees[3].length],["Active Evacuation Centers",centers.length],
       ["Registered Families",modules.families[3].length],["Missing Persons",modules.missing[3].length]]
    : [["Total Centers",centers.length],["Total Capacity",total],
       ["Occupants",people],["Available Slots",total-people]];
  const symbols = ["♙","⌂","◎","⌕"];
  return '<div class="cards">'+items.map(([name,value],i)=>
    `<article><span class="card-symbol" aria-hidden="true">${symbols[i]}</span>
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
  const canEditCenters = canWriteModule("centers");
  const mappedCount = centers.filter(row=>row[4]!=="" && row[5]!=="").length;
  const rows = centers.map((row,index)=>{
    const mapped = row[4]!=="" && row[5]!=="";
    const ratio = row[2] ? row[3]/row[2] : 0;
    const contents = `
      <span class="map-pin" aria-hidden="true">⌖</span>
      <span class="map-center-info"><b>${escapeText(row[0])}</b>
        <small>${escapeText(row[1])} · ${row[3]}/${row[2]} occupants</small>
        ${canEditCenters?`<small>${mapped?"View on map":"Plot on map"}</small>`:""}</span>
      <span class="map-status ${ratio>=1?"full":ratio>=.8?"near":""}">${ratio>=1?"Full":ratio>=.8?"Near full":"Available"}</span>`;
    return canEditCenters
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
    </div>`:""}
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
    const moveAction = canWriteModule("centers") ? '<br><button class="move-center">Move pin</button>' : "";
    const marker = L.circleMarker([latitude,longitude],{
      radius:9,color:"#fff",weight:2,fillColor:color,fillOpacity:.95
    }).addTo(activeMap).bindPopup(
      `<b>${escapeText(row[0])}</b><br>${escapeText(row[1])}<br>${row[3]}/${row[2]} occupants${moveAction}`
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
    $("#map-reset").onclick = ()=>{
      selectPlot("");
      if(located.length===1) activeMap.setView(located[0],15);
      else if(located.length>1) activeMap.fitBounds(L.latLngBounds(located),{padding:[30,30],maxZoom:15});
      else activeMap.setView([14.6680,120.9565],13);
    };
    $("#map-reset").onclick();
    activeMap.on("click",({latlng})=>{
      if(picker.value==="") return;
      const index = picker.value==="new"?undefined:Number(picker.value);
      const point = latlng.wrap();
      edit("centers",index,[point.lat.toFixed(6),point.lng.toFixed(6)]);
    });
  }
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
    (!items.length ? '<p class="empty">No saved activity yet.</p>' : items.map(([name,details,time,color])=>`<div class="row">
      <span class="dot" style="background:${color}">${urgent?"":({"#179345":"✓","#266cd8":"i","#ed9200":"♟"})[color]||"●"}</span>
      <div><b>${escapeText(name)}</b><small>${escapeText(details)}</small></div><time>${escapeText(time)}</time></div>`).join("")
    ) + (compact?footer:"")+"</div>";
}
function showFeed(urgent) {
  form.onsubmit = null;
  form.innerHTML = (urgent?feed("Sample emergency alerts",alerts,"red"):feed("Activity history",activity,"black"))+
    '<button type="button">Close</button>';
  form.querySelector("button").onclick = ()=>dialog.close();
  dialog.showModal();
}
$("#alerts").onclick = () => showFeed(true);
page.addEventListener("click",event=>{
  const button = event.target.closest("[data-feed]");
  if(button) showFeed(button.dataset.feed==="alerts");
  const centerButton = event.target.closest("[data-center-map]");
  if(!centerButton || !activeMap) return;
  const index = centerButton.dataset.centerMap;
  const marker = cityMarkers[index];
  const picker = $("#plot-center");
  picker.value = marker ? "" : index;
  picker.onchange();
  $(".plot-tools").scrollIntoView({block:"nearest"});
  if(marker && picker.value==="") {
    activeMap.setView(marker.getLatLng(),16,{animate:true});
    marker.openPopup();
  }
});
// Shared table and form logic. Changes are committed to MySQL before closing the form.
function records(key) {
  const [, ,fields,data] = modules[key];
  const canWrite = canWriteModule(key);
  const canAdd = canWrite && key !== "users";
  const section = document.createElement("div");
  section.className = "panel";
  section.innerHTML = `<div class="toolbar"><input type="search" placeholder="Search records" aria-label="Search records">
    ${canAdd?'<button class="red" data-add>+ Add record</button>':""}</div>
    <div class="scroll"><table><thead><tr>${fields.map(f=>"<th>"+f+"</th>").join("")}${canWrite?"<th>Actions</th>":""}</tr></thead>
    <tbody></tbody></table></div>`;
  page.append(section);
  const search = section.querySelector("input");
  const body = section.querySelector("tbody");
  function refresh() {
    const term = search.value.trim().toLowerCase();
    body.innerHTML = data.map((row,i)=>row.join(" ").toLowerCase().includes(term)
      ? `<tr>${row.map((v,i)=>`<td data-field="${escapeText(fields[i])}">${escapeText(v)}</td>`).join("")}
        ${canWrite?`<td><button data-index="${i}">Edit</button></td>`:""}</tr>`:"").join("") ||
      `<tr><td colspan="${fields.length+(canWrite?1:0)}">No matching records.</td></tr>`;
  }
  search.oninput = refresh;
  const addButton = section.querySelector("[data-add]");
  if(addButton) addButton.onclick = ()=>edit(key);
  if(canWrite) {
    body.onclick = e=>{ if(e.target.matches("button")) edit(key,Number(e.target.dataset.index)); };
  }
  refresh();
}
function edit(key,index,coordinates) {
  if(!canWriteModule(key) || (key==="users" && index===undefined)) return;
  const [name,,fields,data] = modules[key];
  const values = [...(data[index] || [])];
  if(coordinates) [values[4],values[5]] = coordinates;
  form.innerHTML = `<h2>${name}</h2><p>Local MySQL · Use fictional information only.</p><p role="alert"></p>`+
    fields.map((f,i)=>{
      const centerReference = key!=="centers" && ["Center","From","To"].includes(f);
      if(centerReference) {
        const selected = values[i]??"";
        const options = modules.centers[3].map(([center])=>
          `<option value="${escapeText(center)}" ${center===selected?"selected":""}>${escapeText(center)}</option>`).join("");
        return `<label>${f}<select required><option value="">Select a center</option>${options}</select></label>`;
      }
      if(key==="users" && ["Role","Status"].includes(f)) {
        const options = f==="Role" ? ["Super Admin","Admin","User"] : ["Active","Inactive"];
        return `<label>${f}<select required>${options.map(option=>
          `<option value="${option}" ${option===values[i]?"selected":""}>${option}</option>`).join("")}</select></label>`;
      }
      const coordinate = ["Latitude","Longitude"].includes(f);
      const numeric = ["Age","Capacity","Occupants","Quantity","Members"].includes(f);
      const input = coordinate
        ? `type="number" min="${f==="Latitude"?-90:-180}" max="${f==="Latitude"?90:180}" step="any"`
        : numeric ? 'type="number" min="'+(["Capacity","Members"].includes(f)?1:0)+'" step="1" max="1000000"'
        : 'type="text" maxlength="70" pattern=".*\\S.*"';
      const readonly = key==="users" && f==="Username";
      return `<label>${f}<input ${readonly?"readonly":""} ${coordinate?"":"required"} ${input} value="${escapeText(values[i]??"")}"></label>`;
    }).join("")+`<div class="flex"><button type="button">Cancel</button><button class="red push">Save</button></div>`;
  form.querySelector("button").onclick = ()=>dialog.close();
  const identity = identities[key][index];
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
      await synchronize({key,row,...identity});
      if(key==="users") {
        await refreshAuthState();
        if(!authState.user) {
          dialog.close();
          renderAuth("login","Your account is no longer active. Sign in with an active account.");
          return;
        }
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
    if(current==="register") location.hash="evacuees"; else render();
  };
  dialog.showModal();
}

function render() {
  const id = location.hash.slice(1);
  current = Object.hasOwn(modules,id)?id:"dashboard";
  if(current==="users" && !canManageUsers()) {
    current = "dashboard";
    location.hash = "dashboard";
  }
  if(activeMap) activeMap.remove();
  activeMap = null;
  cityMarkers = {};
  const title = modules[current][0];
  let category;
  const visibleGroups = Object.entries(groups)
    .map(([group,ids])=>[group,ids.filter(key=>key!=="users"||canManageUsers())])
    .filter(([,ids])=>ids.length>0);
  $("nav").innerHTML = visibleGroups.map(([group,ids])=>{
    if(ids.includes(current)) category=group;
    return "<label>"+group+"</label>"+ids.map(key=>{
      const [name,icon] = modules[key];
      const selected = key===current?'class="active" aria-current="page"':"";
      return `<button data-id="${key}" ${selected}><i aria-hidden="true">${icon}</i>${name}</button>`;
    }).join("");
  }).join("");
  document.title = title+" | T.U.L.O.N.G.";
  page.innerHTML = `<div class="hero">
    <div class="tag">${current==="dashboard"?"COMMAND CENTER":category}</div>
    <h1>${title}</h1></div>`;
  if(current==="dashboard") {
    page.innerHTML += cards(true)+'<div class="grid">'+mapPanel()+'<div class="stack">'+
      feed("Sample Alerts",alerts,"red",true)+feed("Recent Activity",activity.slice(0,4),"black",true)+
      "</div></div>"+capacity(4)+'<p class="note">Alerts are examples. Map markers appear when center coordinates are saved.</p>';
  } else if(current==="capacity") page.innerHTML += cards(false)+capacity();
  else if(current==="map") page.innerHTML += mapPanel();
  else if(current==="register") {
    page.innerHTML += '<div class="panel toolbar"><button class="red">Register evacuee</button><a href="#evacuees">View evacuees</a></div>';
    $(".toolbar button").onclick = ()=>edit("evacuees");
    edit("evacuees");
  } else {
    if(current==="centers") page.innerHTML += cards(false);
    records(current);
  }
  initializeCityMap();
  window.scrollTo(0,0);
}
async function startApplication() {
  document.body.classList.remove("auth-pending");
  document.body.classList.add("authenticated");
  $("#account-name").textContent = authState.user.name;
  $("#account-role").textContent = authState.user.role;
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
    renderAuth("login","Open this application through Apache at http://localhost/TULong/.");
    return;
  }
  try {
    await refreshAuthState();
  } catch(error) {
    renderAuth("login",error.message);
    return;
  }
  if(!authState.user) {
    renderAuth("login");
    return;
  }
  await startApplication();
}
start();
