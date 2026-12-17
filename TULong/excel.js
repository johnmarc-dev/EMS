"use strict";

// XLSX is a ZIP of XML parts. Store them uncompressed so exports work offline.
function reportArchive(parts) {
  const encoder = new TextEncoder();
  const local = [], directory = [];
  const words = (...values) => {
    const data = new Uint8Array(values.length * 2);
    const view = new DataView(data.buffer);
    values.forEach((value,i)=>view.setUint16(2*i,value,true));
    return data;
  };
  const integer = value => words(value,value>>>16);
  let offset=0;
  for(const [path,xml] of Object.entries(parts)) {
    const name=encoder.encode(path), bytes=encoder.encode(xml);
    let crc=-1;
    for(const byte of bytes) {
      crc ^= byte;
      for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const info=[words(20,0,0,0,33),integer(~crc),integer(bytes.length),integer(bytes.length),words(name.length,0)];
    local.push(integer(0x04034b50),...info,name,bytes);
    directory.push(integer(0x02014b50),words(20),...info,words(0,0,0,0,0),integer(offset),name);
    offset+=30+name.length+bytes.length;
  }
  const size=directory.reduce((sum,part)=>sum+part.length,0);
  const count=Object.keys(parts).length;
  return new Blob([...local,...directory,integer(0x06054b50),words(0,0,count,count),integer(size),integer(offset),words(0)],
    {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}

function reportWorkbook(title,headers,rows) {
  const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const mime="application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const relationships = entries=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    entries.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join("")+'</Relationships>';
  const escape = value=>String(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const totals=["Total","",0,0,0];
  const data=rows.map(([center,area,capacity,occupants,free])=>{
    capacity=Number(capacity);
    occupants=Number(occupants);
    totals[2]+=capacity;
    totals[3]+=occupants;
    totals[4]+=Number(free);
    return [center,area,capacity,occupants,Number(free),capacity?occupants/capacity:"N/A"];
  });
  totals.push(totals[2]?totals[3]/totals[2]:"N/A");
  const end=data.length+3;
  const sheetRows=[[title],["Exported "+new Date().toLocaleString("en-PH")],headers,...data,totals];
  const contents=sheetRows.map((row,i)=>'<row r="'+(i+1)+'" ht="22" customHeight="1">'+row.map((value,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    const style=i===0||i===2?1:i===end?(j===5?4:3):j===5?2:0;
    // Explicit strings keep names beginning with formula characters literal.
    return typeof value==="number" ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` :
      `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  }).join("")+'</row>').join("");
  return reportArchive({
    "[Content_Types].xml":`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${mime}styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}worksheet+xml"/></Types>`,
    "_rels/.rels":relationships([["officeDocument","xl/workbook.xml"]]),
    "xl/workbook.xml":`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Center occupancy" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":relationships([["worksheet","worksheets/sheet1.xml"],["styles","styles.xml"]]),
    "xl/styles.xml":`<styleSheet xmlns="${ns}">
      <fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/></font><font><b/></font></fonts>
      <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FF930412"/></patternFill></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FFF8E6EA"/></patternFill></fill></fills>
      <borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="5">${[[0,0,0],[1,2,0],[0,0,9],[2,3,0],[2,3,9]].map(([font,fill,num])=>
        `<xf xfId="0" fontId="${font}" fillId="${fill}" numFmtId="${num}" borderId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>`).join("")}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml":`<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols><col min="1" max="1" width="42" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/><col min="3" max="6" width="17" customWidth="1"/></cols>
      <sheetData>${contents}</sheetData><autoFilter ref="A3:F${end}"/><mergeCells count="2"><mergeCell ref="A1:F1"/><mergeCell ref="A2:F2"/></mergeCells></worksheet>`
  });
}

function exportReport(headers,rows) {
  if(!canReadModule("reports") || !rows.length) return;
  const scope=canCreateAdmin()?"Citywide":authState.user.barangay;
  const url=URL.createObjectURL(reportWorkbook("T.U.L.O.N.G. - "+scope+" - Center occupancy",headers,rows));
  const link=document.createElement("a");
  link.href=url;
  link.download="TULong-occupancy-"+new Date().toLocaleDateString("sv-SE")+".xlsx";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
