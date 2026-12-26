let activityEntries = [];
let dataVersion = "";
let polling = false;
let refreshActivityTable = null;

function activityDate(entry) {
  return new Date(entry.saved_at.replace(" ","T")+"Z");
}
function activityFields(entry) {
  const date = activityDate(entry);
  const local = new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,19).replace("T"," ");
  return [local,entry.actor_username||"Unknown",entry.actor_role||"Unknown",
    entry.actor_barangay||(entry.actor_role==="Super Admin"?"Citywide":entry.actor_username?"Unassigned":"Unknown"),
    modules[entry.section]?.[0]||entry.section,entry.action,entry.description||"Details unavailable"];
}
function exportActivity(rows) {
  const quote = value=>{
    let text=String(value);
    if(/^\s*[=+@-]/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  const csv = rows.map(row=>row.map(quote).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;
  link.download="TULong-activity-"+new Date().toISOString().slice(0,10)+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function activityLog() {
  const headers=["Local time","Username","Role","Barangay","Module","Action","Details"];
  const panel=document.createElement("section");
  panel.className="panel audit-log";
  panel.innerHTML=`<div class="toolbar">
    <label>Search<input type="search" placeholder="User, role or details"></label>
    <label>From<input type="date"></label><label>Through<input type="date"></label>
    <label>Module<select></select></label><label>Action<select></select></label>
    <button data-clear>Clear filters</button><button class="red" data-export>Export CSV</button></div>
    <p class="note" role="status"></p>
    <div class="scroll"><table><thead><tr>${headers.map(h=>"<th>"+h+"</th>").join("")}</tr></thead><tbody></tbody></table></div>
    <button data-more>Load older entries</button>`;
  page.append(panel);
  const [search,from,to,section,action]=panel.querySelectorAll("input,select");
  const body=panel.querySelector("tbody");
  const more=panel.querySelector("[data-more]");
  const status=panel.querySelector("[role=status]");
  const download=panel.querySelector("[data-export]");
  const entries=new Map();
  let complete=false,filtered=[];
  function filter() {
    const term=search.value.trim().toLowerCase();
    filtered=[...entries.values()].sort((a,b)=>b.id-a.id).map(activityFields).filter(row=>{
      const day=row[0].slice(0,10);
      return (!from.value||day>=from.value)&&(!to.value||day<=to.value)&&
        (!section.value||row[4]===section.value)&&(!action.value||row[5]===action.value)&&
        row.join(" ").toLowerCase().includes(term);
    });
    status.textContent=filtered.length+" matches in "+entries.size+" loaded entries. "+
      (complete?"All entries loaded.":"Load older entries to include them in search and export.");
    body.innerHTML=filtered.map(row=>"<tr>"+row.map((value,i)=>
      '<td data-field="'+headers[i]+'">'+escapeText(value)+'</td>').join("")+"</tr>").join("")||
      '<tr><td colspan="7">No matching activity.</td></tr>';
    download.disabled=!filtered.length;
    more.hidden=complete;
  }
  function merge(rows) {
    for(const row of rows) entries.set(row.id,row);
    if(rows.length<100) complete=true;
    for(const [select,index] of [[section,4],[action,5]]) {
      const value=select.value;
      const choices=new Set([...entries.values()].map(row=>activityFields(row)[index]));
      select.replaceChildren(new Option("All",""),...[...choices].sort().map(v=>new Option(v,v)));
      select.value=value;
    }
    filter();
  }
  panel.oninput=filter;
  panel.querySelector("[data-clear]").onclick=()=>{
    for(const input of [search,from,to,section,action]) input.value="";
    filter();
  };
  download.onclick=()=>exportActivity([headers,...filtered]);
  more.onclick=async()=>{
    more.disabled=true;
    try {
      const oldest=[...entries.keys()].reduce((a,b)=>Math.min(a,b));
      const response=await fetch("backend/api.php?older="+oldest,{cache:"no-store"});
      if(!response.ok) throw new Error();
      const result=await response.json();
      if(panel.isConnected) merge(result.activity);
    } catch {
      status.textContent="Could not load older entries. Try again.";
    } finally { more.disabled=false; }
  };
  refreshActivityTable=merge;
  merge(activityEntries);
}

function canRefresh() {
  return !document.hidden && document.body.classList.contains("authenticated") &&
    !dialog.open && !$("#profile").open && !authScreen.open && !$("#plot-center")?.value &&
    ["dashboard","map","activity","capacity","reports"].includes(current);
}
async function pollUpdates() {
  if(polling || !canRefresh() || !dataVersion) return;
  polling=true;
  const version=dataVersion,screen=current,user=authState.user;
  try {
    const response=await fetch("backend/api.php?since="+encodeURIComponent(version),{cache:"no-store",signal:AbortSignal.timeout(15000)});
    const result=await response.json();
    if(user!==authState.user || version!==dataVersion || !canRefresh() || current!==screen) return;
    if(response.status===401 || (result.viewer && (result.viewer!==user.username || JSON.stringify(result.access)!==JSON.stringify([user.role,user.subtype,user.barangay])))) return location.reload();
    if(!response.ok) throw new Error();
    $(".green").textContent="System online";
    lastChecked = new Date();
    if($("#city-time")) $("#city-time").textContent = checkTime();
    if(result.unchanged) return;
    const oldCenters=JSON.stringify(modules.centers[3]);
    const mapView=activeMap && {center:activeMap.getCenter(),zoom:activeMap.getZoom(),
      marker:Object.keys(cityMarkers).find(i=>cityMarkers[i].isPopupOpen())};
    const selectedId=mapView?.marker!=null ? identities.centers[mapView.marker].id : null;
    const search=page.querySelector(".toolbar input[type=search]");
    const status=page.querySelector("#report-status")?.value;
    const scroll=window.scrollY;
    applySnapshot(result);
    if(screen==="activity") return refreshActivityTable(activityEntries);
    if(oldCenters===JSON.stringify(modules.centers[3])) {
      if(screen==="map" || screen==="capacity") return;
      if(screen==="dashboard" && !canCreateAdmin()) {
        const fresh=document.createElement("div");
        fresh.innerHTML=roleDashboard();
        for(const selector of [".role-cards",".role-summary"]) {
          const replacement=fresh.querySelector(selector);
          if(replacement) page.querySelector(selector)?.replaceWith(replacement);
        }
        return;
      }
    }
    render();
    if(mapView && activeMap) {
      activeMap.setView(mapView.center,mapView.zoom,{animate:false});
      const index=identities.centers.findIndex(item=>item.id===selectedId);
      if(index>=0) cityMarkers[index]?.openPopup();
    }
    if(search) {
      const next=page.querySelector(".toolbar input[type=search]");
      if(status) page.querySelector("#report-status").value=status;
      next.value=search.value;
      next.oninput();
    }
    window.scrollTo(0,scroll);
  } catch {
    $(".green").textContent="Update failed - retrying";
  } finally { polling=false; }
}
setInterval(pollUpdates,5000);
document.addEventListener("visibilitychange",pollUpdates);
