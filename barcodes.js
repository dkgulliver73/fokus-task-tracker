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
function readRows(sheet){
  const rows=[],errors=[],seen=new Set();
  let first=true;
  sheet.eachRow((line,n)=>{
    if(rows.length+errors.length>=500)throw Error('До 500 строк за одну загрузку');
    const cell=line.getCell(1),value=cell.value;
    if(value==null&&!line.getCell(2).text.trim())return;
    if(first&&/^(ean([\s-]?13)?|штрих[ -]?код|код|gtin([\s-]?13)?)$/i.test(cell.text.trim())){first=false;return}
    first=false;
    const input=typeof value==='number'&&Number.isSafeInteger(value)?String(value).padStart(/^0{13}$/.test(cell.numFmt)?13:0,'0'):typeof value==='string'?value:'';
    const result=validate(input);
    if(result.error||seen.has(result.code)){
      errors.push('Строка '+n+' · '+(result.error||'Повтор '+result.code));return;
    }
    const name=line.getCell(2).text.trim();
    if(name.length>60){errors.push('Строка '+n+' · Название длиннее 60 символов');return}
    seen.add(result.code);rows.push({...result,name});
  });
  return {rows,errors};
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
function mount(board,toast){
  board.innerHTML=`<div class="module-shell ean-shell">
    <div class="module-hero"><div><div class="module-kicker">EAN-13</div><h2>Штрихкоды</h2></div>
      <div class="ean-switch"><button aria-pressed="true" data-tab="single">Один код</button><button aria-pressed="false" data-tab="batch">Список Excel</button></div>
    </div>
    <div class="ean-columns">
      <section class="module-card ean-form">
        <div id="eanSingle">
          <label>Штрихкод<input id="eanCode" class="module-input" type="text" inputmode="numeric" autocomplete="off" placeholder="12 или 13 цифр"></label>
          <div id="eanCheck" role="status"></div>
          <button type="button" class="module-button" data-action="correct" hidden></button>
          <label>Название товара<input class="module-input" id="eanName" placeholder="Необязательно" maxlength="60"></label>
        </div>
        <div id="eanBatch" hidden>
          <strong>Первый лист .xlsx</strong>
          <p>A — штрихкод, B — название товара по желанию. До 500 строк. Для кодов с нулём в начале выберите текстовый формат.</p>
          <input type="file" id="eanFile" accept=".xlsx" hidden><button class="module-button" data-action="file">Выбрать файл</button>
          <div id="eanReport" role="status"></div>
        </div>
        <div class="ean-options"><label>Ширина, мм<input class="module-input" type="number" id="eanWidth" min="30" max="74" value="37.29" step="any"></label>
          <label>Копий на код<input class="module-input" type="number" id="eanCopies" min="1" max="100" value="1"></label></div>
        <label class="ean-tick"><input id="eanDigits" type="checkbox" checked>Показывать цифры под штрихкодом</label>
        <p>Печать на A4 в масштабе 100%. Количество копий применяется к печати и PDF.</p>
      </section>
      <section class="module-card ean-result">
        <div class="ean-line"><strong>Предпросмотр</strong><span id="eanMeasure"></span></div>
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
  function paint(){
    const code=validate(get('Code').value),msg=get('Check'),entered=get('Code').value.trim();
    msg.textContent=!entered?'Для 12 цифр рассчитаем контрольную.':code.error||(code.calculated?'С контрольной цифрой · '+code.code:'Контрольная цифра верна');
    const correct=action('correct');
    correct.hidden=!code.suggestion;
    correct.textContent=code.suggestion?'Использовать '+code.suggestion:'';
    msg.classList.toggle('ean-error',!!entered&&!!code.error);
    const data=batch?rows:code.error?[]:[{...code,name:get('Name').value.trim()}];
    const width=get('Width').valueAsNumber,copies=get('Copies').valueAsNumber;
    const problem=!(width>=30&&width<=74)?'Ширина от 30 до 74 мм':
      !Number.isInteger(copies)||copies<1||copies>100?'От 1 до 100 копий':data.length*copies>2000?'До 2 000 этикеток за раз. Уменьшите число копий.':'';
    labels=problem?[]:data.map(row=>({...label(row,width,get('Digits').checked),code:row.code}));
    pages=labels.length?layout(labels,copies):[];
    const current=labels[index];
    get('Measure').textContent=current?[width,current.height].map(n=>Number(n.toFixed(2)).toLocaleString('ru-RU')).join(' × ')+' мм':'';
    get('Paper').innerHTML=current?current.svg:'<span>'+(problem||(batch?'Загрузите список Excel':code.suggestion?'Сверьте первые 12 цифр с товаром. Если они верны, примените предложенный номер.':entered?'Проверьте код':'Введите код товара'))+'</span>';
    get('Pager').hidden=labels.length<2;
    get('Pager').querySelector('span').textContent=(index+1)+' из '+labels.length;
    action('prev').disabled=index===0;action('next').disabled=index>=labels.length-1;
    for(const button of get('Actions').children){
      button.disabled=!current||busy;
      button.hidden=button.dataset.action==='zip'?!batch:batch&&['copy','png','svg'].includes(button.dataset.action);
    }
    get('Status').textContent=current?('Этикеток · '+(labels.length*copies)+'    /    Листов A4 · '+pages.length):'';
  }
  root.oninput=e=>{if(!busy&&e.target!==get('File'))paint()};
  get('File').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const report=get('Report');
    rows=[];index=0;paint();report.textContent='Читаем файл…';action('file').disabled=true;
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>5242880){report.textContent='Выберите файл .xlsx до 5 МБ';return}
      const Excel=await window.ShopExcel.engine(),book=new Excel.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const result=readRows(book.worksheets[0]);rows=result.rows;
      report.innerHTML='<p>'+escapeText(file.name)+'</p>Принято · '+rows.length+' · Дополнено до 13 цифр · '+rows.filter(r=>r.calculated).length;
      if(result.errors.length)report.innerHTML+='<details open><summary>Пропущено · '+result.errors.length+'</summary>'+result.errors.map(s=>'<p class="ean-error">'+escapeText(s)+'</p>').join('')+'</details>';
    }catch(err){report.textContent=err.message==='До 500 строк за одну загрузку'?err.message:'Не удалось прочитать файл .xlsx'}
    finally{action('file').disabled=false;e.target.value='';index=0;paint()}
  };
  root.onclick=async e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    if(b.dataset.tab){
      batch=b.dataset.tab==='batch';index=0;
      root.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
      get('Single').hidden=batch;get('Batch').hidden=!batch;paint();return;
    }
    const op=b.dataset.action;
    if(op==='correct'){
      const input=get('Code'),{suggestion}=validate(input.value);
      if(suggestion){input.value=suggestion;paint();input.focus()}
      return;
    }
    if(op==='file')return get('File').click();
    if(op==='prev'||op==='next'){index+=op==='next'?1:-1;paint();return}
    const current=labels[index];if(!current)return;
    const filename=batch?'EAN-13':current.code;
    busy=true;
    const enabled=[...root.querySelectorAll('button:enabled,input:enabled')];
    enabled.forEach(el=>el.disabled=true);
    get('Status').textContent='Подготовка…';
    try{
      if(op==='copy'){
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
          files[l.code+'.svg']=zip.strToU8(l.svg);
          files[l.code+'.png']=new Uint8Array(await (await png(l)).arrayBuffer());
        }
        download(new Blob([zip.zipSync(files,{level:0})],{type:'application/zip'}),filename+'.zip');
      }
    }catch{toast(op==='copy'?'Браузер не разрешил копирование. Скачайте PNG.':'Не удалось подготовить файл. Повторите попытку.')}
    finally{busy=false;enabled.forEach(el=>el.disabled=false);paint()}
  };
  paint();
}
window.FocusBarcodes={mount,validate,encode,label,readRows,layout};
})();
