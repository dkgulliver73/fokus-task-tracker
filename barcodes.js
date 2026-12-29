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
function label(row,width,numbers){
  // 95 modules, with quiet zones of 11 modules on the left and 7 on the right.
  const bits=encode(row.code),offset=row.name?13:0,h=offset+(numbers?80:75);
  let bars='',text='';
  for(let i=0;i<bits.length;i++)if(bits[i]==='1'){
    const guard=i<3||i>=92||(i>=45&&i<=49);
    bars+='M'+(11+i)+' '+offset+'h1v'+(guard?75:70)+'h-1Z';
  }
  if(numbers)[...row.code].forEach((n,i)=>{
    const x=i===0?5:i<=6?17.5+(i-1)*7:64.5+(i-7)*7;
    text+='<text x="'+x+'" y="'+(offset+79)+'" font-size="9.6">'+n+'</text>';
  });
  if(row.name){
    const chars=Array.from(row.name);
    const fit=chars.length>19?' textLength="103" lengthAdjust="spacingAndGlyphs"':'';
    text+='<text x="56.5" y="8.5" font-size="6.4" font-weight="bold"'+fit+'>'+escapeText(row.name)+'</text>';
  }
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
function resolveList(text,byId){
  const found=[],missing=[],seen=new Set();
  let duplicates=0;
  let first=true;
  for(const [i,line] of text.split(/\r\n?|\n/).entries()){
    const id=line.split('\t',1)[0].trim();
    if(!id)continue;
    if(first&&/^(лк|код(?:\s+товара)?)$/i.test(id)){first=false;continue}
    first=false;
    const product=byId.get(id);
    if(!product){missing.push('Строка '+(i+1)+' · '+id);continue}
    if(seen.has(product.code)){duplicates++;continue}
    seen.add(product.code);
    found.push({...product});
  }
  return {found,missing,duplicates};
}
function mount(board,toast){
  board.innerHTML=`<div class="module-shell ean-shell">
    <div class="module-hero"><div><div class="module-kicker">EAN-13</div><h2>Штрихкоды</h2></div>
      <div class="ean-switch"><button aria-pressed="true" data-tab="catalog">Справочник</button><button aria-pressed="false" data-tab="single">Один код</button><button aria-pressed="false" data-tab="list">Список ЛК</button><button aria-pressed="false" data-tab="batch">Список Excel</button></div>
    </div>
    <div class="ean-columns">
      <section class="module-card ean-form">
        <div id="eanCatalog">
          <label>Найти товар<input class="module-input" id="eanLookup" type="search" placeholder="Код товара, название или EAN-13" autocomplete="off"></label>
          <p role="status" id="eanInfo"></p>
          <button class="module-button" data-action="reload" hidden>Обновить</button>
          <div id="eanHits"></div>
        </div>
        <div id="eanSingle" hidden>
          <div class="ean-switch" id="eanMode"><button data-mode="ean" aria-pressed="true">По EAN-13</button><button data-mode="lk" aria-pressed="false">По ЛК</button></div>
          <label id="eanById" hidden>ЛК товара<input id="eanId" class="module-input" autocomplete="off" placeholder="Например, 20699"></label>
          <div id="eanManual">
          <label>Штрихкод<input id="eanCode" class="module-input" type="text" inputmode="numeric" autocomplete="off" placeholder="12 или 13 цифр"></label>
          <div id="eanCheck" role="status"></div>
          <button type="button" class="module-button" data-action="correct" hidden></button>
          <label>Название товара<input class="module-input" id="eanName" placeholder="Необязательно" maxlength="60"></label>
        </div>
        </div>
        <div id="eanList" hidden>
          <label>ЛК товаров<textarea id="eanIds" class="module-input" rows="6" placeholder="Вставьте столбец из Excel"></textarea></label>
          <p>Один ЛК на строку. Каждый штрихкод печатается один раз в порядке первого появления. Если столбцов несколько, используем первый.</p>
          <div id="eanSummary" role="status"></div>
          <details id="eanSkipped" hidden><summary></summary><pre></pre></details>
          <button class="module-button" data-action="clear">Очистить</button>
        </div>
        <div id="eanBatch" hidden>
          <strong>Первый лист .xlsx</strong>
          <p>A — код товара, B — наименование, C — штрих-код. Для каждого товара выберем первый верный EAN-13 из файла. До 500 000 строк, 25 МБ.</p><p>Также можно загрузить прежний формат из двух столбцов — штрихкод и название.</p>
          <input type="file" id="eanFile" accept=".xlsx" hidden><button class="module-button" data-action="file">Выбрать файл</button>
          <div id="eanReport" role="status"></div>
          <button class="module-button" data-action="publish" hidden>Сохранить в справочник Focus</button>
          <button class="module-button" data-action="excel" hidden>Скачать весь результат Excel</button>
          <div id="eanFilter" hidden>
            <input id="eanSearch" class="module-input" type="search" aria-label="Поиск товара" placeholder="Код, название или штрихкод">
            <label id="eanMultiLabel"><input type="checkbox" id="eanMulti">Только с несколькими кодами</label>
            <label id="eanPartLabel">Партия для печати и ZIP<select id="eanPart" class="module-input"></select></label>
          </div>
        </div>
        <div id="eanAvailability" role="status" hidden><span></span> <button class="module-button" data-action="retry">Повторить</button></div>
        <div class="ean-options"><label>Ширина, мм<input class="module-input" type="number" id="eanWidth" min="30" max="74" value="37.29" step="any"></label>
          <label>Копий на код<input class="module-input" type="number" id="eanCopies" min="1" max="100" value="1"></label></div>
        <label class="ean-tick"><input id="eanDigits" type="checkbox" checked>Показывать цифры под штрихкодом</label>
        <p>Печать на A4 в масштабе 100%. Количество копий применяется к печати и PDF.</p>
      </section>
      <section class="module-card ean-result">
        <div class="ean-line"><strong>Предпросмотр</strong><span id="eanMeasure"></span></div>
        <div id="eanChoose" hidden>
          <div id="eanItem"></div>
          <select class="module-input" id="eanOptions" aria-label="Штрихкод товара"></select>
        </div>
        <div id="eanPaper"></div>
        <div id="eanPager" hidden><button data-action="prev" class="module-button" aria-label="Предыдущий код">‹</button><span></span><button data-action="next" class="module-button" aria-label="Следующий код">›</button></div>
        <div id="eanActions">
          <button data-action="copy" class="module-button">Копировать PNG</button>
          <button data-action="png" class="module-button">PNG</button>
          <button data-action="svg" class="module-button">SVG</button>
          <button data-action="zip" class="module-button" hidden>ZIP · PNG и SVG</button>
          <button data-action="pdf" class="module-button">PDF</button>
          <button data-action="print" class="module-button primary">Печать</button>
        </div>
        <div role="status" id="eanStatus"></div>
      </section>
    </div>
  </div>`;
  const root=board.querySelector('.ean-shell'),get=id=>root.querySelector('#ean'+id);
  const action=name=>root.querySelector('[data-action="'+name+'"]');
  let batch=false,rows=[],index=0,labels=[],pages=[],busy=false;
  let all=[],errors=[],filtered=[],catalog=false;
  const size=100;
  const {client,user}=window.FocusModulesContext(),owner=user.id;
  root.dataset.owner=owner;
  const storage=client.storage.from('focus-catalogs'),path=owner+'/products.gz';
  const active=()=>root.isConnected&&window.FocusModulesContext().user?.id===owner;
  let browsing=true,products=[],matches=[],selected=null,request=0,timer;
  let byId=new Map(),list=false,byLk=false,one=null,pasted=[],loading=true;
  function refreshInputs(target){
    if(target!==get('Ids')){
      const item=byId.get(get('Id').value.trim());
      one=item?{...item}:null;
    }
    if(target===get('Id'))return;
    const {found,missing,duplicates}=resolveList(get('Ids').value,byId);
    pasted=found;
    get('Summary').textContent=byId.size&&found.length+missing.length?'К печати · '+found.length+(duplicates?' · Пропущено дублей · '+duplicates:''):'';
    const skipped=get('Skipped');
    skipped.hidden=!byId.size||!missing.length;
    skipped.querySelector('summary').textContent='Нет в справочнике с EAN-13 · '+missing.length;
    skipped.querySelector('pre').textContent=missing.join('\n');
  }
  function setProducts(items){
    products=items;byId=new Map(items.map(item=>[item.id,item]));
    loading=false;refreshInputs();lookup();
  }
  function lookup(){
    const query=get('Lookup').value.trim();
    matches=findProducts(products,query);
    const match=matches[0];
    selected=match?{...match,code:match.options.includes(query)?query:match.code}:null;
    get('Hits').innerHTML=matches.map((r,i)=>'<button type="button" data-hit="'+i+'" aria-pressed="'+(i===0)+'">'+escapeText(r.name)+'<small>'+escapeText(r.id)+' · '+(r.options.includes(query)?query:r.code)+'</small></button>').join('');
    get('Hits').scrollTop=0;
    paint();
  }
  async function loadCatalog(){
    const seq=++request;loading=true;paint();
    get('Info').textContent='Загружаем справочник…';action('reload').hidden=true;
    try{
      const {data,error}=await storage.download(path);
      if(error)throw error;
      const decoded=await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).json();
      if(seq!==request||!active())return;
      setProducts(decoded.rows);
      get('Info').textContent=products.length.toLocaleString('ru-RU')+' товаров · Показаны первые 30 совпадений';
    }catch(err){
      if(seq===request)get('Info').textContent=String(err.statusCode)==='404'?'Загрузите справочник через «Список Excel».':'Не удалось загрузить справочник. Повторите попытку.';
    }finally{if(seq===request){loading=false;action('reload').hidden=false;paint()}}
  }
  async function publish(){
    if(!active()||!catalog||!all.length||!confirm('Заменить справочник на всех устройствах? Будет сохранено товаров — '+all.length+'.'))return;
    busy=true;action('publish').disabled=action('file').disabled=true;
    try{
      const blob=await new Response(new Blob([JSON.stringify({rows:all,errors})]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
      if(!active())return;
      const {error}=await storage.upload(path,blob,{upsert:true,contentType:'application/gzip',cacheControl:'0'});
      if(error)throw error;
      request++;setProducts(all.map(r=>({...r})));action('reload').hidden=false;
      get('Info').textContent=products.length.toLocaleString('ru-RU')+' товаров · Показаны первые 30 совпадений';
      get('Lookup').value='';lookup();toast('Справочник сохранён','success');
    }catch{toast('Не удалось сохранить справочник. Повторите попытку.')}
    finally{busy=false;action('publish').disabled=action('file').disabled=false;paint()}
  }
  function selectPart(){
    const start=Number(get('Part').value)||0;
    rows=filtered.slice(start,start+size);index=0;paint();
  }
  function filter(){
    const query=get('Search').value.trim().toLowerCase();
    filtered=all.filter(r=>(!get('Multi').checked||r.options?.length>1)&&
      (!query||r.id?.toLowerCase().includes(query)||r.name.toLowerCase().includes(query)||r.code.includes(query)||r.options?.some(c=>c.includes(query))));
    const parts=get('Part');parts.replaceChildren();
    for(let i=0;i<filtered.length;i+=size)parts.add(new Option((i+1)+'–'+Math.min(filtered.length,i+size)+' из '+filtered.length,i));
    get('PartLabel').hidden=filtered.length<=size;
    selectPart();
  }
  function paint(){
    const code=validate(get('Code').value),msg=get('Check'),entered=get('Code').value.trim();
    msg.textContent=!entered?'Для 12 цифр рассчитаем контрольную.':code.error||(code.calculated?'С контрольной цифрой · '+code.code:'Контрольная цифра верна');
    const correct=action('correct');
    correct.hidden=!code.suggestion;
    correct.textContent=code.suggestion?'Использовать '+code.suggestion:'';
    msg.classList.toggle('ean-error',!!entered&&!!code.error);
    const singleLk=!browsing&&!batch&&!list&&byLk;
    const multi=batch||list;
    const item=browsing?selected:one;
    const data=list?pasted:batch?rows:browsing||singleLk?(item?[item]:[]):code.error?[]:[{...code,name:get('Name').value.trim()}];
    const unavailable=!byId.size&&(list||singleLk);
    get('Availability').hidden=!unavailable;
    get('Availability').querySelector('span').textContent=loading?'Загружаем справочник…':'Справочник недоступен.';
    action('retry').hidden=loading;
    const width=get('Width').valueAsNumber,copies=get('Copies').valueAsNumber;
    const problem=!(width>=30&&width<=74)?'Ширина от 30 до 74 мм':
      !Number.isInteger(copies)||copies<1||copies>100?'От 1 до 100 копий':data.length*copies>2000?'До 2 000 этикеток за раз. Сократите список или число копий.':'';
    labels=problem?[]:data.map(row=>({...label(row,width,get('Digits').checked),code:row.code}));
    pages=labels.length?layout(labels,copies):[];
    const row=data[index];
    const options=get('Options');
    get('Choose').hidden=!row?.id;
    if(row?.id){
      const caption=row.id+' · '+row.name;
      if(get('Item').textContent!==caption){
        get('Item').title=get('Item').textContent=caption;
        get('Item').scrollTop=0;
      }
      options.replaceChildren(...row.options.map(c=>new Option(c,c,false,c===row.code)));
      options.disabled=row.options.length<2;
      options.title=options.disabled?'Единственный штрихкод':'Выбрать другой штрихкод';
    }
    const current=labels[index];
    get('Measure').textContent=current?[width,current.height].map(n=>Number(n.toFixed(2)).toLocaleString('ru-RU')).join(' × ')+' мм':'';
    const hint=unavailable?'Ожидаем справочник':list?(get('Ids').value.trim()?'Нет подходящих товаров':'Вставьте список ЛК'):singleLk?(get('Id').value.trim()?'ЛК не найден среди товаров с EAN-13':'Введите ЛК товара'):'';
    get('Paper').innerHTML=current?current.svg:'<span>'+(problem||hint||(browsing?(products.length?'Товар не найден':'Выберите товар из справочника'):batch?(all.length?'Нет совпадений':errors.length?'Нет валидных кодов':'Загрузите список Excel'):code.suggestion?'Сверьте первые 12 цифр с товаром. Если они верны, примените предложенный номер.':entered?'Проверьте код':'Введите код товара'))+'</span>';
    get('Pager').hidden=labels.length<2;
    get('Pager').querySelector('span').textContent=(index+1)+' из '+labels.length;
    action('prev').disabled=index===0;action('next').disabled=index>=labels.length-1;
    for(const button of get('Actions').children){
      button.disabled=!current||busy;
      button.hidden=button.dataset.action==='zip'?!multi:multi&&['copy','png','svg'].includes(button.dataset.action);
    }
    get('Status').textContent=current?('Этикеток · '+(labels.length*copies)+'    /    Листов A4 · '+pages.length):'';
  }
  root.oninput=e=>{
    if(busy||e.target===get('File'))return;
    if(e.target===get('Ids')||e.target===get('Id')){index=0;refreshInputs(e.target);paint();return}
    if(e.target===get('Lookup')){clearTimeout(timer);selected=null;get('Hits').replaceChildren();paint();timer=setTimeout(lookup,180);return}
    if(e.target===get('Search')||e.target===get('Multi'))return filter();
    if(e.target===get('Part'))return selectPart();
    if(e.target===get('Options')){
      const row=browsing?selected:list?pasted[index]:batch?rows[index]:one;
      if(list&&pasted.some(item=>item!==row&&item.code===e.target.value)){
        toast('Этот штрихкод уже есть в списке печати');
      }else row.code=e.target.value;
    }
    paint();
  };
  get('File').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const report=get('Report');
    all=[];errors=[];get('Search').value='';get('Multi').checked=false;
    get('Filter').hidden=action('publish').hidden=action('excel').hidden=true;
    filter();report.textContent='Читаем файл…';action('file').disabled=true;
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>25*1024*1024){report.textContent='Выберите файл .xlsx до 25 МБ';return}
      const result=await importFile(file);
      all=result.rows;errors=result.errors;catalog=result.catalog;
      const multi=all.filter(r=>r.options?.length>1).length;
      report.innerHTML='<p>'+escapeText(file.name)+'</p>'+(catalog?'Товаров с EAN-13 · '+all.length+' · С несколькими кодами · '+multi:'Принято · '+all.length+' · Дополнено до 13 цифр · '+all.filter(r=>r.calculated).length);
      if(errors.length)report.innerHTML+='<details><summary>Пропущено · '+errors.length+'</summary>'+errors.slice(0,100).map(s=>'<p class="ean-error">'+escapeText(s)+'</p>').join('')+(errors.length>100?'Показаны первые 100':'')+'</details>';
      action('excel').hidden=!catalog;action('publish').hidden=!catalog||!all.length;
      get('Filter').hidden=!all.length;
      get('MultiLabel').hidden=!multi;
      filter();
    }catch(err){report.textContent=err.message.startsWith('До ')?err.message:'Не удалось прочитать файл .xlsx'}
    finally{action('file').disabled=false;e.target.value='';index=0;paint()}
  };
  root.onclick=async e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    if(b.dataset.mode){
      byLk=b.dataset.mode==='lk';
      get('Manual').hidden=byLk;get('ById').hidden=!byLk;
      for(const btn of get('Mode').children)btn.setAttribute('aria-pressed',String(btn===b));
      paint();get(byLk?'Id':'Code').focus();return;
    }
    if(b.dataset.tab){
      list=b.dataset.tab==='list';get('List').hidden=!list;
      browsing=b.dataset.tab==='catalog';batch=b.dataset.tab==='batch';index=0;
      root.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
      get('Catalog').hidden=!browsing;get('Single').hidden=list||batch||browsing;get('Batch').hidden=!batch;paint();return;
    }
    const op=b.dataset.action;
    if(op==='clear'){get('Ids').value='';index=0;refreshInputs(get('Ids'));paint();get('Ids').focus();return}
    if(op==='reload'||op==='retry')return loadCatalog();
    if(op==='publish')return publish();
    if(b.dataset.hit!==undefined){
      const item=matches[Number(b.dataset.hit)],q=get('Lookup').value.trim();
      selected={...item,code:item.options.includes(q)?q:item.code};
      for(const btn of get('Hits').children)btn.setAttribute('aria-pressed',String(btn===b));
      paint();return;
    }
    if(op==='correct'){
      const input=get('Code'),{suggestion}=validate(input.value);
      if(suggestion){input.value=suggestion;paint();input.focus()}
      return;
    }
    if(op==='file')return get('File').click();
    if(op==='prev'||op==='next'){index+=op==='next'?1:-1;paint();return}
    const current=labels[index];if(!current&&op!=='excel')return;
    const filename=batch||list?'EAN-13':current.code;
    busy=true;
    const enabled=[...root.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];
    enabled.forEach(el=>el.disabled=true);
    get('Status').textContent='Подготовка…';
    try{
      if(op==='excel')await exportCatalog(all,errors);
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
  paint();loadCatalog();
}
window.FocusBarcodes={resolveList,findProducts,mount,validate,encode,label,readRows,layout};
})();
