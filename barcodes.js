(()=>{
'use strict';
const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const right=left.map(bits=>bits.replace(/[01]/g,c=>c==='1'?'0':'1'));
const odd=right.map(bits=>bits.split('').reverse().join(''));
function validate(value){
  const digits=String(value??'').replace(/\s/g,'');
  if(!/^\d{12,13}$/.test(digits))return {error:'Введите 12 или 13 цифр'};
  const base=digits.slice(0,12);
  const sum=[...base].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);
  const check=(10-sum%10)%10;
  if(digits.length===13&&Number(digits[12])!==check)return {error:'Неверная контрольная цифра. Ожидается '+check,suggestion:base+check};
  return {code:base+check,calculated:digits.length===12};
}
function encode(code){
  const pattern=parity[code[0]];
  return '101'+[...code.slice(1,7)].map((c,i)=>(pattern[i]==='L'?left:odd)[c]).join('')+
    '01010'+[...code.slice(7)].map(c=>right[c]).join('')+'101';
}
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Lay out the title in font units so preview, SVG and raster exports agree.
function productTitle(name){
  if(!name)return {offset:0,svg:''};
  const glyphs=window.FocusLabelGlyphs;
  const chars=Array.from(name.trim().replace(/\s+/g,' '));
  const advance=c=>glyphs?.[c]?.[0]??1000;
  const measure=line=>line.reduce((w,c)=>w+advance(c),0);
  let lines,size;
  for(size=6.4;size>0;size=+(size-.2).toFixed(1)){
    const maxWidth=103000/size;
    lines=[];
    let line=[];
    for(const word of chars.join('').split(' ')){
      const letters=Array.from(word);
      if(line.length&&measure(line)+advance(' ')+measure(letters)>maxWidth){
        lines.push(line);line=[];
      }
      if(line.length)line.push(' ');
      for(const c of letters){
        if(measure(line)+advance(c)>maxWidth){lines.push(line);line=[]}
        line.push(c);
      }
    }
    if(line.length)lines.push(line);
    if(lines.length<=2||size<=5.4)break;
  }
  const step=size*1.22;
  const offset=Math.max(13,Math.ceil(5+lines.length*step));
  const scale=size/1000;
  const content=lines.map((line,i)=>{
    const y=+(2.6+size*.86+i*step).toFixed(2);
    if(!glyphs)return '<text x="56.5" y="'+y+'" font-size="'+size+'" font-weight="600">'+escapeText(line.join(''))+'</text>';
    let x=-measure(line)/2;
    const paths=line.map(c=>{
      const glyph=glyphs[c];
      const shape=glyph?(glyph[1]?'<path transform="translate('+x+')" d="'+glyph[1]+'"/>':''):
        '<text x="'+(x+500)+'" transform="scale(1 -1)" font-size="900">'+escapeText(c)+'</text>';
      x+=advance(c);return shape;
    }).join('');
    return '<g transform="translate(56.5 '+y+') scale('+scale+' -'+scale+')">'+paths+'</g>';
  }).join('');
  return {offset,svg:'<g><title>'+escapeText(name)+'</title>'+content+'</g>'};
}
function label(row,width,numbers){
  // 95 modules, with quiet zones of 11 modules on the left and 7 on the right.
  const bits=encode(row.code),{offset,svg:title}=productTitle(row.name),h=offset+(numbers?80:75);
  let bars='',text='';
  for(let i=0;i<bits.length;i++)if(bits[i]==='1'){
    const guard=i<3||i>=92||(i>=45&&i<=49);
    bars+='M'+(11+i)+' '+offset+'h1v'+(guard?75:70)+'h-1Z';
  }
  if(numbers)[...row.code].forEach((n,i)=>{
    const x=i===0?5:i<=6?17.5+(i-1)*7:64.5+(i-7)*7;
    text+='<text x="'+x+'" y="'+(offset+79)+'" font-size="9.6">'+n+'</text>';
  });
  text+=title;
  const height=Number((h*width/113).toFixed(4));
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'mm" height="'+height+'mm" viewBox="0 0 113 '+h+'" role="img" aria-label="EAN-13 '+row.code+'"><rect width="113" height="'+h+'" fill="white"/><path fill="black" shape-rendering="crispEdges" d="'+bars+'"/><g fill="black" text-anchor="middle" font-family="Arial, sans-serif">'+text+'</g></svg>';
  return {svg,width,height,h};
}
async function png(l){
  const url=URL.createObjectURL(new Blob([l.svg],{type:'image/svg+xml'}));
  try{
    const img=new Image();img.src=url;await img.decode();
    const canvas=document.createElement('canvas'),scale=Math.ceil(l.width*24/113);
    canvas.width=113*scale;canvas.height=l.h*scale;
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error()),'image/png'));
  }finally{URL.revokeObjectURL(url)}
}
const dependencies={};
async function library(name,path){
  if(window[name])return window[name];
  if(!dependencies[name])dependencies[name]=new Promise((resolve,reject)=>{
    const tag=document.createElement('script');tag.src='./vendor/'+path;
    tag.onload=()=>resolve(window[name]);
    tag.onerror=()=>{delete dependencies[name];reject(Error('Не удалось загрузить модуль'))};
    document.head.append(tag);
  });
  return dependencies[name];
}
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function cellValue(cell){
  const v=cell.value;
  const raw=v&&typeof v==='object'&&'result' in v?v.result:v;
  if(typeof raw==='number'&&Number.isSafeInteger(raw)&&raw>=0)
    return String(raw).padStart(/^0{1,13}$/.test(cell.numFmt)?cell.numFmt.length:0,'0');
  return typeof raw==='string'?raw.trim():'';
}
function readRows(sheet){
  const rows=[],errors=[],seen=new Set(),groups=new Map();
  let catalog=null,count=0;
  sheet.eachRow((line,n)=>{
    const a=line.getCell(1),b=line.getCell(2),c=line.getCell(3);
    const input=cellValue(a),name=b.text.trim();
    if(a.value==null&&!name&&c.value==null)return;
    if(catalog===null){
      const header=/^код\s*товара$/i.test(input)||/^штрих[\s-]*код$/i.test(c.text.trim());
      catalog=header||c.value!=null;
      if(header||(!catalog&&/^(ean([\s-]?13)?|штрих[ -]?код|код|gtin([\s-]?13)?)$/i.test(input)))return;
    }
    if(++count>500000)throw RangeError('До 500 000 строк за одну загрузку');
    if(catalog){
      if(!input){errors.push('Строка '+n+' · Нет кода товара');return}
      if(!groups.has(input))groups.set(input,{id:input,name,codes:new Set()});
      const group=groups.get(input);
      if(!group.name)group.name=name;
      // The product register must supply a complete EAN. Never synthesize a missing digit.
      const result=validate(cellValue(c));
      if(result.code&&!result.calculated)group.codes.add(result.code);
      return;
    }
    const result=validate(input);
    if(result.error||seen.has(result.code)){
      errors.push('Строка '+n+' · '+(result.error||'Повтор '+result.code));return;
    }
    if(name.length>60){errors.push('Строка '+n+' · Название длиннее 60 символов');return}
    seen.add(result.code);rows.push({...result,name});
  });
  for(const {id,name,codes} of groups.values()){
    const options=[...codes];
    if(options.length)rows.push({id,name,code:options[0],options});
    else errors.push(id+' · '+name+' · Нет валидного EAN-13');
  }
  return {rows,errors,catalog:!!catalog};
}
async function importFile(file){
  const bytes=await file.arrayBuffer();
  if(location.protocol==='file:'||!window.Worker){
    const Excel=await window.ShopExcel.engine(),book=new Excel.Workbook();
    await book.xlsx.load(bytes);
    return readRows(book.worksheets[0]);
  }
  const worker=new Worker('./barcode-import-worker.js?v=2');
  try{
    return await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>data.failure?reject(Error(data.failure)):resolve(data);
      worker.onerror=()=>reject(Error('Не удалось загрузить обработчик Excel'));
      worker.postMessage(bytes,[bytes]);
    });
  }finally{worker.terminate()}
}
async function exportCatalog(rows,errors){
  const Excel=await window.ShopExcel.engine(),book=new Excel.Workbook();
  const sheet=book.addWorksheet('Выбранные коды');
  sheet.columns=[{header:'Код товара',width:18},{header:'Наименование',width:55},{header:'Штрих-код',width:20}];
  for(const row of rows)sheet.addRow([row.id,row.name,row.code]);
  if(errors.length){
    const skipped=book.addWorksheet('Пропущено');
    skipped.getColumn(1).width=90;
    for(const text of errors)skipped.addRow([text]);
  }
  download(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'EAN-13.xlsx');
}
function layout(labels,copies){
  const stepX=labels[0].width+4,stepY=Math.max(...labels.map(l=>l.height))+4;
  const cols=Math.floor(194/stepX),rows=Math.floor(281/stepY),per=cols*rows;
  const pages=[];
  for(let i=0;i<labels.length*copies;i++){
    const slot=i%per;
    if(!slot)pages.push([]);
    pages.at(-1).push({index:Math.floor(i/copies),x:(210-cols*stepX)/2+2+slot%cols*stepX,y:10+Math.floor(slot/cols)*stepY});
  }
  return pages;
}
async function makePdf(labels,pages){
  const {PDFDocument}=await library('PDFLib','pdf-lib-1.17.1.min.js');
  const doc=await PDFDocument.create(),pt=72/25.4,images=[];
  for(const slots of pages){
    const page=doc.addPage([210*pt,297*pt]);
    for(const {index,x,y} of slots){
      const l=labels[index];
      if(!images[index])images[index]=await doc.embedPng(await (await png(l)).arrayBuffer());
      page.drawImage(images[index],{x:x*pt,y:(297-y-l.height)*pt,width:l.width*pt,height:l.height*pt});
    }
  }
  return new Blob([await doc.save()],{type:'application/pdf'});
}
function printLabels(labels,pages){
  document.getElementById('eanPrint')?.remove();
  const root=document.createElement('div');root.id='eanPrint';
  root.innerHTML='<style>@page{size:A4 portrait;margin:0}</style>'+pages.map(slots=>'<section>'+slots.map(({index,x,y})=>'<div style="left:'+x+'mm;top:'+y+'mm">'+labels[index].svg+'</div>').join('')+'</section>').join('');
  document.body.append(root);
  window.addEventListener('afterprint',()=>root.remove(),{once:true});
  window.print();
}
function findProducts(items,query){
  const q=query.trim().toLowerCase(),terms=q.split(/\s+/);
  const hits=[],exact=[];
  for(const item of items){
    if(q&&(item.id===q||item.options.includes(q)))exact.push(item);
    else if(hits.length<30&&(!q||item.id.includes(q)||item.options.some(c=>c.includes(q))||
      terms.every(term=>item.name.toLowerCase().includes(term))))hits.push(item);
    if((!q&&hits.length===30)||exact.length===30)break;
  }
  return exact.concat(hits).slice(0,30);
}
function catalogIndex(products){
  const ids=new Map(),codes=new Map(),names=new Map();
  for(const item of products){
    ids.set(item.id,item);
    for(const c of item.options)if(!codes.has(c))codes.set(c,item);
    const key=item.name.trim().toLowerCase();
    names.set(key,names.has(key)?null:item);
  }
  return {ids,codes,names};
}
function resolveInput(text,idx){
  const rows=[],errors=[],seen=new Set();
  let duplicates=0,correct='',calculated=0;
  const lines=text.split(/\r\n?|\n/).map((line,i)=>({q:line.split('\t')[0].trim(),n:i+1})).filter(x=>x.q);
  if(lines.length>1&&/^(лк|код(?: товара)?|штрих[ -]?код|ean[ -]?13|наименование)$/i.test(lines[0].q))lines.shift();
  for(const {q,n} of lines){
    const digits=q.replace(/\s/g,''),check=validate(digits);
    const id=idx.ids.get(q);
    const match=id||idx.codes.get(check.code)||(!check.code&&idx.names.get(q.toLowerCase()));
    if(!match&&!check.code){
      const reason=/^\d{13}$/.test(digits)?check.error:idx.names.has(q.toLowerCase())?'Уточните ЛК':'Нет точного совпадения';
      errors.push('Строка '+n+' · '+q+' · '+reason);
      if(lines.length===1)correct=check.suggestion||'';
      continue;
    }
    const code=id?id.code:check.code||match.code;
    if(seen.has(code)){duplicates++;continue}
    seen.add(code);
    if(!id&&check.calculated)calculated++;
    rows.push(match?{...match,code}:{id:'',code,options:[code],name:''});
  }
  return {rows,errors,duplicates,correct,calculated,lines};
}
function mount(board,toast,retained=()=>false){
  board.innerHTML=`<div class="module-shell ean-shell">
    <div class="ean-bar">
      <div><strong>Справочник</strong> <span id="eanInfo" role="status"></span></div>
      <div class="ean-tools">
        <button class="module-button" data-action="reload">Обновить</button>
        <input type="file" id="eanFile" accept=".xlsx" hidden>
        <button class="module-button" data-action="file">Импорт Excel</button>
      </div>
    </div>
    <div class="ean-columns">
      <section class="module-card ean-form">
        <div class="ean-line"><label for="eanIds"><strong>ЛК, название или EAN-13</strong></label><button data-action="clear">Очистить</button></div>
        <textarea class="module-input" id="eanIds" rows="8" spellcheck="false" placeholder="Введите товар или вставьте столбец из Excel"></textarea>
        <div id="eanHelp">Один товар на строку. Из Excel берём первый столбец. Повторные штрихкоды пропускаем.</div>
        <div id="eanSummary" role="status"></div>
        <button class="module-button" data-action="correct" hidden></button>
        <details id="eanSkipped" hidden><summary></summary><pre></pre></details>
        <div id="eanImport" hidden>
          <strong id="eanFilename"></strong>
          <label><input id="eanMulti" type="checkbox"> Только с несколькими кодами</label>
          <select class="module-input" id="eanPart" aria-label="Партия для печати"></select>
          <button class="module-button" data-action="excel">Скачать результат Excel</button>
          <button class="module-button" data-action="publish">Заменить справочник</button>
          <button class="module-button" data-action="exit">Закрыть файл</button>
        </div>
        <details class="ean-guide"><summary>Формат Excel</summary>Первый лист .xlsx, до 500 000 строк и 25 МБ. Для справочника — ЛК, наименование, штрихкод в столбцах A, B, C. Для разовой печати — штрихкод и название в A и B.</details>
      </section>
      <section class="module-card ean-products">
        <div class="ean-line"><strong id="eanHeading">Товары</strong><span id="eanCount"></span></div>
        <div id="eanHits"></div>
      </section>
      <section class="module-card ean-result">
        <div class="ean-line"><strong>Предпросмотр</strong><span id="eanMeasure"></span></div>
        <div id="eanChoose">
          <div id="eanItem"></div>
          <select class="module-input" id="eanOptions" aria-label="Штрихкод товара"></select>
        </div>
        <div id="eanPaper"></div>
        <div id="eanPager"><button data-action="prev" class="module-button" aria-label="Предыдущий код">‹</button><span></span><button data-action="next" class="module-button" aria-label="Следующий код">›</button></div>
        <div class="ean-tools"><button data-action="copy" class="module-button">Копировать PNG</button><button data-action="png" class="module-button">PNG</button><button data-action="svg" class="module-button">SVG</button></div>
        <div class="ean-settings">
          <label>Ширина, мм<input class="module-input" type="number" id="eanWidth" min="30" max="74" value="37.29" step="any"></label>
          <label>Копий на код<input class="module-input" type="number" id="eanCopies" min="1" max="100" value="1"></label>
        </div>
        <label class="ean-tick"><input id="eanDigits" type="checkbox" checked> Показывать цифры под штрихкодом</label>
        <div id="eanStatus" role="status"></div>
        <div id="eanActions" class="ean-tools">
          <button data-action="zip" class="module-button">ZIP · PNG и SVG</button>
          <button data-action="pdf" class="module-button">PDF</button>
          <button data-action="print" class="module-button primary">Печать</button>
        </div>
      </section>
    </div>
  </div>`;
  const root=board.querySelector('.ean-shell'),get=id=>root.querySelector('#ean'+id);
  const action=name=>root.querySelector('[data-action="'+name+'"]');
  const {client,user}=window.FocusModulesContext(),owner=user.id;
  root.dataset.owner=owner;
  const storage=client.storage.from('focus-catalogs'),path=owner+'/products.gz';
  const active=()=>(root.isConnected||retained(root))&&window.FocusModulesContext().user?.id===owner;
  let products=[],idx=catalogIndex([]),file=null,filtered=[],rows=[],hits=[],index=0,labels=[],pages=[],busy=false,timer,request=0,correct='';
  const input=get('Ids'),part=get('Part'),nameInput=document.createElement('input');
  nameInput.className='module-input';nameInput.placeholder='Название товара (необязательно)';
  nameInput.setAttribute('aria-label','Название товара');nameInput.maxLength=60;
  get('Item').after(nameInput);
  let loading=false,failed=false;
  const waiting=()=>loading&&!products.length&&!file;
  function showLoading(){
    const list=get('Hits');
    if(list.getAttribute('aria-busy')==='true')return;
    get('Heading').textContent='Справочник';
    get('Count').textContent='';
    list.setAttribute('aria-busy','true');
    list.innerHTML='<p>Загружаем справочник… Список ЛК уже можно вставить.</p>'+
      '<div class="ean-placeholder" aria-hidden="true"></div>'.repeat(5);
    rows=[];hits=[];correct='';action('correct').hidden=true;
    report([],'');paint();
  }
  function setProducts(items){
    loading=false;failed=false;action('reload').disabled=false;
    products=items;idx=catalogIndex(items);
    get('Info').textContent=items.length.toLocaleString('ru-RU')+' товаров';
    if(!file&&!busy)resolve();
  }
  async function loadCatalog(){
    const seq=++request;
    loading=true;
    if(waiting())showLoading();
    get('Info').textContent=products.length?'Обновляем…':'Загружаем…';action('reload').disabled=true;
    try{
      const {data,error}=await storage.download(path);
      if(error)throw error;
      const decoded=await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).json();
      if(seq===request&&active())setProducts(decoded.rows);
    }catch{
      if(seq!==request||!active())return;
      loading=false;failed=true;
      if(!products.length&&!file)resolve();
      get('Info').textContent=products.length?'Не удалось обновить':'Недоступен · повторите загрузку или импортируйте Excel';
    }finally{if(seq===request)action('reload').disabled=false}
  }
  async function publish(){
    if(!active()||!file?.catalog||!file.rows.length||!confirm('Заменить справочник на всех устройствах? Товаров в новом справочнике — '+file.rows.length+'.'))return;
    const blob=await new Response(new Blob([JSON.stringify({rows:file.rows,errors:file.errors})]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    if(!active())return;
    const {error}=await storage.upload(path,blob,{upsert:true,contentType:'application/gzip',cacheControl:'0'});
    if(error)throw error;
    request++;setProducts(file.rows.map(r=>({...r})));toast('Справочник сохранён','success');
  }
  function report(errors,summary){
    get('Summary').textContent=summary;
    const el=get('Skipped');el.hidden=!errors.length;
    el.querySelector('summary').textContent='Пропущено · '+errors.length;
    el.querySelector('pre').textContent=errors.slice(0,100).join('\n')+(errors.length>100?'\nПоказаны первые 100':'');
  }
  function resolve(){
    clearTimeout(timer);index=0;correct='';hits=[];
    if(waiting())return showLoading();
    if(file){
      const q=input.value.trim().toLowerCase();
      filtered=file.rows.filter(r=>(!get('Multi').checked||r.options?.length>1)&&(!q||r.id?.includes(q)||r.name.toLowerCase().includes(q)||r.code.includes(q)||r.options?.some(c=>c.includes(q))));
      part.replaceChildren();
      for(let i=0;i<filtered.length;i+=100)part.add(new Option((i+1)+'–'+Math.min(filtered.length,i+100)+' из '+filtered.length,i));
      part.hidden=filtered.length<=100;rows=filtered.slice(0,100);
      report(file.errors,'Найдено в файле · '+filtered.length+(filtered.length>100?' · Печать партиями по 100':''));
    }else{
      const result=resolveInput(input.value,idx);
      rows=result.rows;correct=result.correct;
      if(!rows.length&&result.lines.length<=1&&!correct){
        const q=result.lines[0]?.q||'';
        hits=findProducts(products,q);
      }
      const manual=rows.length===1&&!rows[0].id;
      if(manual)rows[0].name=nameInput.value;
      const summary=[];
      if(rows.length)summary.push('К печати · '+rows.length);
      if(result.duplicates)summary.push('Пропущено дублей · '+result.duplicates);
      if(result.calculated)summary.push('Рассчитана контрольная цифра · '+result.calculated);
      if(correct)summary.push('Неверная контрольная цифра. Сверьте номер с товаром.');
      if(hits.length&&input.value.trim())summary.push('Выберите товар из найденных');
      report(hits.length||correct?[]:result.errors,summary.join(' · '));
    }
    action('correct').hidden=!correct;action('correct').textContent='Использовать '+correct;
    renderRows();paint();
  }
  function renderRows(){
    const list=get('Hits');
    if(list.hasAttribute('aria-busy')){
      list.removeAttribute('aria-busy');
      if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        list.animate?.([{opacity:0.35},{opacity:1}],{duration:240,easing:'ease-out'});
    }
    const items=hits.length?hits:rows;
    if(!items.length&&!file&&!products.length&&!correct){
      get('Heading').textContent='Справочник';
      get('Count').textContent='';
      list.innerHTML=failed?'<p>Справочник недоступен. Нажмите «Обновить», чтобы попробовать снова.</p>':'<p>В справочнике пока нет товаров. Импортируйте файл Excel.</p>';
      return;
    }
    get('Heading').textContent=hits.length?(input.value.trim()?'Совпадения':'Справочник'):'К печати';
    get('Count').textContent=items.length?(hits.length?'Показано · ':'')+items.length:'';
    get('Hits').innerHTML=items.map((r,i)=>'<button data-hit="'+i+'" aria-pressed="'+(!hits.length&&index===i)+'"><span>'+escapeText(r.name||'Без названия')+'</span><small>'+(r.id?'ЛК '+escapeText(r.id)+' · ':'')+escapeText(r.code)+'</small></button>').join('')||'<p>Нет товаров для печати</p>';
    get('Hits').scrollTop=0;
  }
  function paint(){
    const width=get('Width').valueAsNumber,copies=get('Copies').valueAsNumber;
    const problem=!(width>=30&&width<=74)?'Ширина от 30 до 74 мм':
      !Number.isInteger(copies)||copies<1||copies>100?'От 1 до 100 копий':rows.length*copies>2000?'До 2 000 этикеток за раз. Сократите список или число копий.':'';
    labels=problem?[]:rows.map(row=>({...label(row,width,get('Digits').checked),code:row.code}));
    pages=labels.length?layout(labels,copies):[];
    showCurrent(problem);
  }
  function showCurrent(problem=''){
    const row=rows[index],current=labels[index],options=get('Options');
    nameInput.hidden=!row||!!row.id||!!file||rows.length!==1;
    get('Item').hidden=!nameInput.hidden;
    get('Item').scrollTop=0;
    get('Item').title=get('Item').textContent=row?((row.id?'ЛК '+row.id+' · ':'')+(row.name||'Без названия')):'Выберите товар';
    options.replaceChildren(...(row?.options||[row?.code||'—']).map(c=>new Option(c,c,false,c===row?.code)));
    options.disabled=options.length<2;
    get('Measure').textContent=current?[current.width,current.height].map(n=>Number(n.toFixed(2)).toLocaleString('ru-RU')).join(' × ')+' мм':'';
    get('Paper').innerHTML=current?current.svg:'<span>'+(problem||(correct?'Проверьте код':'Выберите товар или вставьте список'))+'</span>';
    get('Pager').querySelector('span').textContent=rows.length?(index+1)+' из '+rows.length:'—';
    action('prev').disabled=index===0;action('next').disabled=index>=rows.length-1;
    for(const op of ['copy','png','svg','zip','pdf','print'])action(op).disabled=!current||busy;
    action('zip').hidden=rows.length<2;
    get('Status').textContent=current?('Этикеток · '+(labels.length*get('Copies').valueAsNumber)+'    /    Листов A4 · '+pages.length):problem||'Печать на A4 в масштабе 100%';
  }
  function go(i){
    const hitsBox=get('Hits');
    hitsBox.children[index]?.setAttribute('aria-pressed','false');
    index=i;
    const button=hitsBox.children[i];
    button?.setAttribute('aria-pressed','true');
    if(button){
      const offset=button.getBoundingClientRect().top-hitsBox.getBoundingClientRect().top;
      if(offset<0)hitsBox.scrollTop+=offset;
      else if(offset+button.offsetHeight>hitsBox.clientHeight)hitsBox.scrollTop+=offset+button.offsetHeight-hitsBox.clientHeight;
    }
    if(labels.length)showCurrent();else paint();
  }
  function changeFile(next,filename=''){
    file=next;input.value='';nameInput.value='';
    get('Import').hidden=!file;get('Help').hidden=!!file;
    input.placeholder=file?'Поиск в загруженном файле':'Введите товар или вставьте столбец из Excel';
    get('Filename').textContent=filename;
    action('publish').hidden=!file?.catalog||!file.rows.length;
    action('excel').hidden=!file?.catalog;
    get('Multi').checked=false;
    get('Multi').parentElement.hidden=!file?.rows.some(r=>r.options?.length>1);
    resolve();
  }
  get('File').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    const button=action('file');
    button.disabled=true;button.textContent='Читаем файл…';
    try{
      if(!/\.xlsx$/i.test(f.name)||f.size>25*1024*1024)return toast('Выберите файл .xlsx до 25 МБ');
      const result=await importFile(f);
      if(active())changeFile(result,f.name);
    }catch(err){toast(err.message.startsWith('До ')?err.message:'Не удалось прочитать .xlsx')}
    finally{button.disabled=false;button.textContent='Импорт Excel';e.target.value=''}
  };
  root.oninput=e=>{
    if(busy||e.target===get('File'))return;
    if(e.target===input){
      nameInput.value='';clearTimeout(timer);get('Summary').textContent='';get('Skipped').hidden=true;
      if(waiting())return;
      rows=[];hits=[];index=0;get('Hits').replaceChildren();action('correct').hidden=true;
      paint();timer=setTimeout(resolve,130);return;
    }
    if(e.target===get('Multi'))return resolve();
    if(e.target===part){
      index=0;rows=filtered.slice(+part.value,+part.value+100);renderRows();
    }
    if(e.target===nameInput&&rows.length===1){
      rows[0].name=nameInput.value.trim();renderRows();
    }
    if(e.target===get('Options')){
      const code=e.target.value;
      if(rows.some((r,i)=>i!==index&&r.code===code))toast('Этот штрихкод уже есть в списке печати');
      else{
        rows[index].code=code;
        get('Hits').children[index].querySelector('small').textContent='ЛК '+rows[index].id+' · '+code;
      }
    }
    paint();
  };
  root.onclick=async e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    const op=b.dataset.action;
    if(op==='reload')return loadCatalog();
    if(op==='file')return get('File').click();
    if(op==='exit')return changeFile(null);
    if(op==='clear'||op==='correct'){
      input.value=op==='clear'?'':correct;nameInput.value='';resolve();input.focus();return;
    }
    if(b.dataset.hit!==undefined){
      const i=Number(b.dataset.hit);
      if(!hits.length)return go(i);
      input.value=hits[i].id;resolve();return;
    }
    if(op==='prev'||op==='next')return go(index+(op==='next'?1:-1));
    const current=labels[index];if(!current&&!['excel','publish'].includes(op))return;
    const filename=labels.length>1&&['pdf','print','zip'].includes(op)?'EAN-13':current?.code;
    busy=true;
    const enabled=[...root.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];
    enabled.forEach(el=>el.disabled=true);
    get('Status').textContent='Подготовка…';
    try{
      if(op==='publish')await publish();
      else if(op==='excel')await exportCatalog(file.rows,file.errors);
      else if(op==='copy'){
        await navigator.clipboard.write([new ClipboardItem({'image/png':png(current)})]);
        toast('Изображение скопировано','success');
      }else if(op==='print')printLabels(labels,pages);
      else if(op==='svg')download(new Blob([current.svg],{type:'image/svg+xml'}),filename+'.svg');
      else if(op==='png')download(await png(current),filename+'.png');
      else if(op==='pdf')download(await makePdf(labels,pages),filename+'.pdf');
      else if(op==='zip'){
        const zip=await library('fflate','fflate-0.8.2.min.js'),files={};
        for(const [i,l] of labels.entries()){
          if(!root.isConnected)return;
          get('Status').textContent='Готовим архив · '+(i+1)+' из '+labels.length;
          const key=l.code+(files[l.code+'.svg']?'_'+(i+1):'');
          files[key+'.svg']=zip.strToU8(l.svg);
          files[key+'.png']=new Uint8Array(await (await png(l)).arrayBuffer());
        }
        download(new Blob([zip.zipSync(files,{level:0})],{type:'application/zip'}),filename+'.zip');
      }
    }catch{toast(op==='copy'?'Браузер не разрешил копирование. Скачайте PNG.':'Не удалось подготовить файл. Повторите попытку.')}
    finally{busy=false;enabled.forEach(el=>el.disabled=false);paint()}
  };
  loadCatalog();
}
window.FocusBarcodes={catalogIndex,resolveInput,findProducts,mount,validate,encode,label,readRows,layout};
})();
