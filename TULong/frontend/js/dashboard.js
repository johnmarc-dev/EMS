"use strict";

let dashboardArea = "";
let trendDays = 7;
let lastChecked = null;

function checkTime() {
  return lastChecked?.toLocaleTimeString("en-PH",{timeZone:"Asia/Manila"}) || "—";
}

function dashboardControls() {
  return `<div class="city-controls">
    <select id="city-area" aria-label="Filter by barangay">
      <option value="">All Barangays</option>
      ${barangayOptions.map(area=>`<option ${area===dashboardArea?"selected":""} value="${escapeText(area)}">${escapeText(area)}</option>`).join("")}
    </select>
    <small>Last updated <time id="city-time">${checkTime()}</time></small>
  </div>`;
}

function incidentGroup(value) {
  const status = String(value).trim().toLowerCase();
  if(/^(resolved|closed|completed|cancelled|canceled)$/.test(status)) return "Resolved";
  if(/^(pending|reported|new|open)$/.test(status)) return "Pending";
  if(/^(in[- ]progress|ongoing|responding|active|under investigation)$/.test(status)) return "In progress";
  return "Other";
}

function citySnapshot() {
  const rows = key=>modules[key][3] || [];
  const inArea = area=>!dashboardArea || area===dashboardArea;
  const centers = rows("centers").filter(row=>inArea(row[1])).sort((a,b)=>b[3]/b[2]-a[3]/a[2]);
  const names = new Set(centers.map(row=>row[0]));
  const byCenter = (key,index)=>rows(key).filter(row=>names.has(row[index]));
  const incidents = rows("incidents").filter(row=>inArea(row[3]));
  const open = incidents.filter(row=>incidentGroup(row[2])!=="Resolved");
  const missing = rows("missing").filter(row=>inArea(row[2]) &&
    !/^(found|located|reunited|resolved|closed|safe)$/i.test(row[4].trim()));
  const alerts = [];
  for(const [name,,max,count] of centers) {
    if(count>=max*0.8) alerts.push([count>=max?0:2,"centers",capacityStatus(max,count)+" — "+name,
      count+" / "+max+" occupants ("+Math.floor(count*100/max)+"%)","capacity"]);
  }
  for(const [,,priority,status] of byCenter("medical",1)) {
    if(/^(critical|emergency)$/i.test(priority.trim()) && !/^(resolved|closed|discharged|completed|treated)$/i.test(status.trim()))
      alerts.push([0,"medical","Critical medical case","Review medical assistance records","medical"]);
  }
  for(const [name,location,status,area] of open)
    alerts.push([1,"incidents",name,[status,location,area].filter(Boolean).join(" · "),"incidents"]);
  for(const [item,quantity,center] of byCenter("supplies",2))
    if(Number(quantity)===0) alerts.push([2,"supplies","Out of stock — "+item,center,"supplies"]);
  alerts.sort((a,b)=>a[0]-b[0]);
  return {centers,incidents,open,missing,alerts,families:byCenter("families",2),attendance:byCenter("attendance",1)};
}

function emergencyAlerts(alerts,compact) {
  const list = compact ? alerts.slice(0,4) : alerts;
  return `<div class="panel feed urgent emergency">
    <h3 class="red">${uiIcon("incidents")} Emergency Alerts</h3>
    ${list.map(([level,icon,title,detail,target])=>`<a class="emergency-row level-${level}" href="#${target}">
      ${uiIcon(icon)}<div><b>${escapeText(title)}</b><small>${escapeText(detail)}</small></div></a>`).join("") ||
      '<p class="empty">No current emergency alerts.</p>'}
    ${compact && alerts.length ? `<button class="red more" data-feed="alerts">View All Alerts (${alerts.length})</button>` : ""}
  </div>`;
}

function incidentChart(rows) {
  const groups = [["Pending","#cd0010"],["In progress","#f59e0b"],["Resolved","#13853d"],["Other","#686e80"]];
  let offset = 0;
  const segments = [], labels = [];
  for(const [label,color] of groups) {
    const count = rows.filter(row=>incidentGroup(row[2])===label).length;
    if(!count && label==="Other") continue;
    labels.push(`<li><span style="--key:${color}">${label}</span><b>${count}</b></li>`);
    if(!count) continue;
    const end = offset+count*100/rows.length;
    segments.push(`${color} ${offset}% ${end}%`);
    offset = end;
  }
  const fill = segments.length ? "conic-gradient("+segments.join(",")+")" : "#e5e6ec";
  return `<div class="panel city-chart"><h3>${uiIcon("reports")} Incident Overview</h3>
    <div class="incident-body"><div class="incident-ring" style="background:${fill}">
      <div><strong>${rows.length}</strong>Incidents</div></div><ul>${labels.join("")}</ul></div></div>`;
}

// Attendance stores local date/time strings. Only dated check-ins and check-outs belong on the chart.
function attendanceChart(rows) {
  const now = new Date(Date.now()+8*3600000);
  const today = Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  const daily = Array.from({length:trendDays},(_,i)=>{
    const date = new Date(today-(trendDays-1-i)*86400000);
    return {day:date.toISOString().slice(0,10),label:date.toLocaleDateString("en-PH",{month:"short",day:"numeric",timeZone:"UTC"}),counts:[0,0]};
  });
  const days = new Map(daily.map(day=>[day.day,day]));
  for(const [,,action,time] of rows) {
    const day = days.get(String(time).slice(0,10));
    const index = ["check-in","check-out"].indexOf(action.trim().toLowerCase());
    if(day && index!==-1) day.counts[index]++;
  }
  const step = Math.ceil(Math.max(...daily.flatMap(d=>d.counts))/4);
  const x = i=>trendDays===1?235:40+390*i/(trendDays-1);
  const y = n=>152-132*n/(4*step);
  const labels = daily.map((d,i)=>i===daily.length-1 || i%(trendDays===30?7:1)===0 && (trendDays!==30||i!==28)
    ? `<text x="${x(i)}" y="174" text-anchor="middle">${d.label}</text>`:"").join("");
  const lines = ["#cd0010","#272a38"].map((color,j)=>{
    const coords=daily.map((d,i)=>[x(i),y(d.counts[j])]);
    return `<g stroke="${color}" stroke-width="2.5"><polyline fill="none" points="${coords.join(" ")}" />
      ${coords.map(([cx,cy],i)=>`<circle cx="${cx}" cy="${cy}" r="${j?3:5}" fill="white"><title>${daily[i].label}: ${daily[i].counts[j]} check-${j?"outs":"ins"}</title></circle>`).join("")}</g>`;
  });
  const plot = step ? `<svg class="trend" role="img" aria-label="Daily attendance" viewBox="0 0 470 185">
    <desc>${daily.map(d=>d.label+": "+d.counts[0]+" in, "+d.counts[1]+" out").join("; ")}</desc>
    ${[0,1,2,3,4].map(i=>`<path stroke="#d8dce4" d="M40 ${152-i*33}H430"/><text x="33" y="${156-i*33}" text-anchor="end">${step*i}</text>`).join("")}
    ${labels}${lines.join("")}</svg>` : '<p class="empty">No attendance recorded for this period.</p>';
  return `<div class="panel city-chart attendance-trend"><h3>${uiIcon("capacity")} Evacuee Population Trend
    <select id="trend-days" aria-label="Attendance period">${[1,7,30].map(n=>`<option value="${n}" ${trendDays===n?"selected":""}>${n===1?"Today":"Last "+n+" days"}</option>`).join("")}</select></h3>
    ${plot}<div class="trend-key"><span style="--key:#cd0010">Check-ins</span><span style="--key:#272a38">Check-outs</span></div></div>`;
}

function cityDashboard() {
  const data = citySnapshot();
  const {centers,alerts} = data;
  const occupants = centers.reduce((total,r)=>total+Number(r[3]),0);
  const spaces = centers.reduce((total,r)=>total+Number(r[2])-Number(r[3]),0);
  const available = centers.filter(r=>Number(r[2])>Number(r[3])).length;
  const cards = [
    ["Current Evacuees",occupants,"capacity","evacuees"],
    ["Centers with Space",available+"/"+centers.length,"centers","centers"],
    ["Registered Families",data.families.length,"families","teams"],
    ["Available Spaces",spaces,"capacity","capacity"],
    ["Active Incidents",data.open.length,"incidents","incidents"],
    ["Missing Persons",data.missing.length,"missing","missing"]
  ];
  return `<div class="cards role-cards city-cards">${cards.map(([title,value,target,icon])=>
    `<a href="#${target}"><div class="metric-icon">${uiIcon(icon)}</div><span>${title}</span><strong>${value.toLocaleString()}</strong></a>`).join("")}</div>
    <div class="grid city-overview">${mapPanel(true)}${emergencyAlerts(alerts,true)}</div>
    ${capacity(4,centers)}
    <div class="city-charts">${attendanceChart(data.attendance)}${incidentChart(data.incidents)}</div>`;
}
