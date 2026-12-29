(()=>{
'use strict';
let mode=null,library=[],libraryProjects=[],currentLibraryProjectId=null,libraryChannel=null,libraryRefreshTimer=null,libraryPoller=null,libraryLoadSeq=0,librarySelectionMode=false,librarySelectedIds=new Set(),libraryLastSelectedId=null,vaultRows=[],vaultItems=[],vaultKey=null,vaultProfile=null,lockTimer=null,vaultExpiresAt=0,revealTimers=new Map(),vaultDrag=null,pendingImages=[],removedImages=new Set();
const VAULT_SESSION_KEY='focus-vault-session-v1',VAULT_SESSION_MS=10*60*1000;
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ctx=()=>window.FocusModulesContext?.()||{};
const uid=()=>ctx().user?.id;
function toast(s,tone='default'){let stack=$('#moduleToastStack');if(!stack){stack=document.createElement('div');stack.id='moduleToastStack';stack.className='module-toast-stack';stack.setAttribute('role','status');stack.setAttribute('aria-live','polite');document.body.append(stack)}const n=document.createElement('div');n.className=`module-toast ${tone==='success'?'success':''}`;n.textContent=s;stack.append(n);requestAnimationFrame(()=>requestAnimationFrame(()=>n.classList.add('visible')));setTimeout(()=>{n.classList.remove('visible');n.classList.add('leaving');const remove=()=>{n.remove();if(!stack.children.length)stack.remove()};n.addEventListener('transitionend',remove,{once:true});setTimeout(remove,500)},2400)}
function needAuth(){if(!ctx().client||!uid()){renderMessage('Войдите в Focus','Библиотека, доступы и магазины синхронизируются через ваш аккаунт.');return true}return false}
function renderMessage(title,text){$('#board').innerHTML=`<div class="module-shell"><div class="module-empty"><h3>${esc(title)}</h3><p>${esc(text)}</p></div></div>`}
function resetLibrarySelection(){librarySelectionMode=false;librarySelectedIds.clear();libraryLastSelectedId=null}
// Keep navigation state only for the current account and tab.
let workspaceOwner,barcodeRoot;
const positions=new Map(),queries=new Map();
function checkOwner(){
  if(workspaceOwner===uid())return;
  workspaceOwner=uid();
  barcodeRoot=null;
  positions.clear();queries.clear();resetLibrarySelection();shopFilter='';
}
function rememberView(){
  checkOwner();
  const key=mode||$('.nav [data-view].active')?.dataset.view;
  if(!key)return;
  const board=$('#board'),search=board.querySelector('#shopSearch,#libSearch,#vaultSearch');
  if(search)queries.set(key,search.value);
  const offsets=[board,...board.querySelectorAll('#eanHits,#eanIds,#eanSkipped pre,#eanItem')];
  positions.set(key,offsets.map(el=>el.scrollTop));
  if(mode==='library')stopLibraryRealtime();
  if(mode==='shops')leaveShops();
}
function restorePosition(key){
  const board=$('#board'),saved=positions.get(key);
  [board,...board.querySelectorAll('#eanHits,#eanIds,#eanSkipped pre,#eanItem')].forEach((el,i)=>{
    el.scrollTop=saved?.[i]||0;
  });
}
async function setMode(next,{persist=true}={}){
  if(mode!==next)rememberView();
  mode=next;
  if(persist)localStorage.setItem('focus_module_view',next);
  document.body.classList.toggle('module-mode',!!mode);
  document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.module===mode));
  if(mode)await render();
}
document.querySelectorAll('[data-module]').forEach(button=>button.addEventListener('click',()=>{
  if(button.dataset.module===mode)return;
  setMode(button.dataset.module);
}));
// Leave the module before the task handler renders the selected view.
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{
  if(!mode&&b.classList.contains('active'))return;
  rememberView();
  mode=null;
  localStorage.removeItem('focus_module_view');
  document.body.classList.remove('module-mode');
  setTimeout(()=>{if(!mode&&b.classList.contains('active'))restorePosition(b.dataset.view)},0);
},true));
async function render(){if(!mode)return;checkOwner();const requested=mode;if(needAuth())return;
if(mode==='barcodes'){
  $('.topbar h1').textContent='Штрихкоды';
  const board=$('#board');
  if(barcodeRoot&&barcodeRoot.parentNode===board)return;
  if(barcodeRoot)board.replaceChildren(barcodeRoot);
  else{
    window.FocusBarcodes.mount(board,toast,root=>root===barcodeRoot);
    barcodeRoot=board.querySelector('.ean-shell');
  }
  restorePosition(mode);
  return;
}
$('.topbar h1').textContent=mode==='library'?'Библиотека':mode==='shops'?'Магазины':'Доступы';$('#board').innerHTML='<div class="module-shell"><div class="module-empty"><h3>Загружаем…</h3></div></div>';if(mode==='library')await loadLibrary(requested);else if(mode==='shops')await loadShops();else await loadVault(requested);if(mode===requested)restorePosition(mode);}

let shopRequest=0, hideShopPassword=null, shopFilter='';
const shopCities={'64':'Балаково','73':'Ульяновск'};
function parseShopAddress(address){
  const prefix=/^\s*(?:мг|mg)[\s-]*(64|73)(?!\d)[\s,.:–—-]*/i.exec(address);
  const rest=address.slice(prefix?.[0].length||0);
  const city=/^\s*(блк|влс|улн|бкл|дмт|ишв|нул|чрд)(?:[\s,.:–—-]+|$)/i.exec(rest);
  const code=city?(/^(блк|влс)$/i.test(city[1])?'64':'73'):prefix?.[1]||'';
  return {code,title:rest.slice(city?.[0].length||0).trim()};
}
function shopCode(address){return parseShopAddress(address).code}
function shopTitle(address){return parseShopAddress(address).title}
function leaveShops(){
  shopRequest++;
  hideShopPassword?.();
  $('#shopTransfer')?.closest('.module-overlay')?.remove();
  $('#shopForm')?.closest('.module-overlay')?.remove();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideShopPassword?.()});
window.addEventListener('blur',()=>hideShopPassword?.());
async function shopRpc(op,item={},fields={}){
  const {data,error}=await ctx().client.rpc('focus_shops',{op,shop:item.id??null,rev:item.revision??null,...fields});
  if(error)throw error;
  return data;
}
async function loadShops(){
  hideShopPassword?.();
  const owner=uid(),seq=++shopRequest,valid=()=>mode==='shops'&&uid()===owner&&seq===shopRequest;
  const query=$('#shopSearch')?.value??queries.get('shops')??'';
  let shops;
  try{shops=await shopRpc('list')}catch{
    if(!valid())return;
    renderMessage('Не удалось загрузить магазины','Проверьте подключение и повторите попытку.');
    const retry=document.createElement('button');
    retry.className='module-button';retry.textContent='Повторить';retry.onclick=loadShops;
    $('#board .module-empty').append(retry);return;
  }
  if(!valid())return;
  $('#board').innerHTML=`<div class="module-shell"><div class="module-hero"><div>
    <h2>Магазины</h2><p>Нажмите на IP или пароль, чтобы скопировать.</p></div>
    <div class="module-actions"><input class="module-input module-search" type="search" id="shopSearch" placeholder="Найти адрес или IP" aria-label="Найти адрес или IP">
    <button class="module-button primary" id="shopNew">＋ Добавить</button></div></div>
    <div class="shop-tools"><div id="shopCities" role="group" aria-label="Город"></div>
    <div class="shop-files"><button class="module-button" id="shopImport">Импорт Excel</button>
    <button class="module-button" id="shopExport">Экспорт Excel</button></div></div>
    <div class="module-grid vault-grid vault-reorder-disabled" id="shopGrid"></div></div>`;
  const search=$('#shopSearch'),grid=$('#shopGrid');
  let visible=[];
  const tabs=$('#shopCities');
  tabs.innerHTML=['','64','73'].map(code=>{
    const n=code?shops.filter(s=>shopCode(s.address)===code).length:shops.length;
    return `<button type="button" data-city="${code}">${shopCities[code]||'Все'} <span>${n}</span></button>`;
  }).join('');
  tabs.onclick=e=>{
    const button=e.target.closest('button');
    if(button){shopFilter=button.dataset.city;draw()}
  };
  function draw(){
    hideShopPassword?.();
    const q=search.value.trim().toLowerCase();
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.city===shopFilter));
    const rows=shops.filter(s=>{
      const code=shopCode(s.address);
      return (!shopFilter||code===shopFilter)&&[s.address,s.ip,shopCities[code]].join(' ').toLowerCase().includes(q);
    });
    const split=!shopFilter&&rows.length>0;
    grid.classList.toggle('shop-split',split);
    visible=rows;
    $('#shopExport').disabled=!shops.length;
    if(split){
      const groups=['64','73',''].map(code=>({code,items:rows.filter(s=>shopCode(s.address)===code)}));
      visible=groups.flatMap(g=>g.items);
      grid.innerHTML=groups.filter(g=>g.code||g.items.length).map(({code,items})=>
        `<section class="shop-group${code?'':' shop-other'}">
          <h3 class="shop-heading">${shopCities[code]||'Без города'} <span>${items.length}</span></h3>
          <div class="shop-rows">${items.map(shopCard).join('')||'<p>Нет магазинов</p>'}</div>
        </section>`).join('');
      return;
    }
    grid.innerHTML=rows.length?rows.map(shopCard).join(''):`<div class="module-empty"><h3>${q?'Ничего не найдено':'Магазинов пока нет'}</h3><p>${q?'Проверьте город, адрес или IP.':shopFilter?'Добавьте магазин с кодом МГ'+shopFilter+'.':'Добавьте первый магазин.'}</p></div>`;
  }
  search.value=query;search.oninput=draw;draw();
  $('#shopNew').onclick=()=>shopDialog();
  $('#shopImport').onclick=()=>shopTransfer(false,shops,visible,valid);
  $('#shopExport').onclick=()=>shopTransfer(true,shops,visible,valid);
  grid.onclick=async e=>{
    const button=e.target.closest('button'),card=e.target.closest('article');
    if(!button||!card||!valid())return;
    const item=shops.find(x=>x.id===card.dataset.id),act=button.dataset.act;
    if(act==='edit')return shopDialog(item);
    if(act==='ip')return copySecret(item.ip,'IP скопирован');
    const field=card.querySelector('[data-password]');
    const shown=button.getAttribute('aria-pressed')==='true';
    hideShopPassword?.();
    if(shown)return;
    const read=async()=>{
      const value=await shopRpc('password',item);
      if(!valid()||!card.isConnected||typeof value!=='string')throw Error();
      return value;
    };
    button.disabled=true;
    try{
      if(act==='password'){
        if(window.ClipboardItem&&navigator.clipboard?.write){
          const blob=read().then(v=>new Blob([v],{type:'text/plain'}));
          await navigator.clipboard.write([new ClipboardItem({'text/plain':blob})]);
          toast('Пароль скопирован','success');
        }else await copySecret(await read(),'Пароль скопирован');
        return;
      }
      let timer;
      const hide=()=>{
        clearTimeout(timer);field.textContent='••••••••••••';button.classList.remove('active');
        button.setAttribute('aria-pressed','false');button.setAttribute('aria-label',button.title='Показать пароль');
        if(hideShopPassword===hide)hideShopPassword=null;
      };
      hideShopPassword=hide;
      const value=await read();
      if(hideShopPassword!==hide||document.hidden)return;
      field.textContent=value;button.classList.add('active');button.setAttribute('aria-pressed','true');
      button.setAttribute('aria-label',button.title='Скрыть пароль');timer=setTimeout(hide,12000);
    }catch{if(valid())toast('Не удалось получить или скопировать пароль. Обновите раздел.')}
    finally{button.disabled=false}
  };
}
function shopTransfer(exporting,shops,visible,valid){
  hideShopPassword?.();
  const overlay=dialog(`<h2>${exporting?'Экспорт':'Импорт'} магазинов</h2>
  <div id="shopTransfer">
    ${exporting?`
      ${visible.length!==shops.length?`<label><input type="radio" name="scope" value="shown" ${visible.length?'checked':'disabled'}>Текущая выборка · ${visible.length}</label>`:''}
      <label><input type="radio" name="scope" value="all" ${visible.length===shops.length||!visible.length?'checked':''}>Все магазины · ${shops.length}</label>
      <p>В файле .xlsx будут IP и полное название магазина.</p>
      <label><input type="checkbox" id="withPasswords">Добавить пароли в колонку C</label>
      <p class="shop-warning" id="plainWarning" hidden>Пароли будут видны в открытом виде всем, у кого есть файл. Храните его в защищённом месте.</p>
    `:`
      <p>Первый лист .xlsx, до 2 000 строк и 5 МБ. Заголовки необязательны.</p>
      <div class="shop-summary"><span>A · IP</span><span>B · Магазин с кодом</span><span>C · Пароль</span></div>
      <p>Чтобы сохранить нули в начале пароля, задайте колонке C текстовый формат до ввода данных.</p>
      <input type="file" id="shopFile" accept=".xlsx" aria-label="Выбрать файл Excel">
      <div id="shopPreview"></div>
      <label id="updateLabel" hidden><input type="checkbox" id="shopUpdate">Обновить совпадения по IP</label>
      <p id="replaceWarning" class="shop-warning" hidden>Название и заполненный пароль заменят текущие значения. Пустая ячейка C сохранит старый пароль.</p>
    `}
    <div id="transferStatus" role="status" aria-live="polite"></div>
    <div class="module-dialog-actions"><button class="module-button" data-close>Отмена</button>
    <button class="module-button primary" id="transferGo" ${exporting?'':'disabled'}>${exporting?'Скачать .xlsx':'Загрузить'}</button></div>
  </div>`);
  const active=()=>overlay.isConnected&&valid(),go=$('#transferGo'),status=$('#transferStatus');
  const controls=overlay.querySelectorAll('button,input');
  const busy=value=>controls.forEach(b=>b.disabled=value);
  const info=text=>{status.textContent=text};
  function issues(errors){
    if(!errors.length)return '';
    return `<details><summary>Пропущенные строки · ${errors.length}</summary>${errors.map(e=>`<p>Строка ${e.line} — ${esc(e.message)}</p>`).join('')}</details>`;
  }
  async function processRows(rows,action){
    let next=0,done=0;
    info('Обработано 0 из '+rows.length);
    await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
      while(active()&&next<rows.length){
        const index=next++;
        await action(rows[index],index);
        info('Обработано '+(++done)+' из '+rows.length);
      }
    }));
  }
  if(exporting){
    const passwords=$('#withPasswords');
    passwords.onchange=()=>{
      $('#plainWarning').hidden=!passwords.checked;
      go.textContent=passwords.checked?'Скачать с паролями':'Скачать .xlsx';
    };
    go.onclick=async()=>{
      if(!active())return;
      const all=overlay.querySelector('input[name=scope]:checked').value==='all';
      const rows=(all?shops:visible).map(s=>({...s})),include=passwords.checked;
      if(!rows.length)return;
      busy(true);
      try{
        let failed=false;
        if(include)await processRows(rows,async row=>{
          if(failed)return;
          try{row.password=await shopRpc('password',row)}catch{failed=true}
        });
        if(!active())return;
        if(failed)throw Error();
        info('Готовим файл…');
        const bytes=await ShopExcel.workbook(rows,include);
        if(!active())return;
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        const link=document.createElement('a');
        link.href=url;link.download='Магазины'+(!all&&shopFilter?' '+shopCities[shopFilter]:'')+(include?' с паролями':'')+'.xlsx';
        overlay.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
        closeDialog();toast('Файл подготовлен','success');
      }catch{
        busy(false);
        if(!visible.length)overlay.querySelector('[value=shown]').disabled=true;
        info('Не удалось подготовить файл. Обновите раздел и повторите попытку.');
      }finally{rows.forEach(row=>delete row.password)}
    };
    return;
  }
  const input=$('#shopFile'),preview=$('#shopPreview'),update=$('#shopUpdate');
  let plan,selected=[];
  function choose(){
    selected=plan.rows.filter(r=>!r.item||update.checked);
    $('#replaceWarning').hidden=!update.checked;
    go.disabled=!selected.length;
    go.textContent='Загрузить · '+selected.length;
  }
  update.onchange=choose;
  input.onchange=async()=>{
    const file=input.files[0];
    go.disabled=true;preview.replaceChildren();update.checked=false;
    $('#updateLabel').hidden=$('#replaceWarning').hidden=true;
    plan=null;selected=[];info('');
    if(!file)return;
    input.disabled=true;info('Проверяем строки…');
    try{
      const latest=await shopRpc('list');
      if(!active())return;
      plan=await ShopExcel.inspect(file,latest,shopTitle);
      if(!active())return;
      const matches=plan.rows.filter(r=>r.item);
      preview.innerHTML=`<p>Лист «${esc(plan.sheet)}»</p>
        <div class="shop-summary"><span>Новые · ${plan.rows.length-matches.length}</span><span>Совпадения по IP · ${matches.length}</span></div>
        ${matches.length?`<details><summary>Сравнить совпадения</summary>${matches.map(r=>`<p>${esc(r.item.ip)} · ${esc(r.item.address)} → ${esc(r.fields.addr)}</p>`).join('')}</details>`:''}
        ${issues(plan.errors)}`;
      $('#updateLabel').hidden=!matches.length;
      info(plan.rows.length?'':'Нет подходящих строк.');
      choose();
    }catch(error){info(error instanceof Error?error.message:'Не удалось проверить файл или загрузить список магазинов.')}
    finally{input.disabled=false}
  };
  go.onclick=async()=>{
    if(!active()||!selected.length)return;
    busy(true);
    const failed=[];
    let created=0,updated=0;
    await processRows(selected,async row=>{
      try{
        await shopRpc(row.item?'update':'create',row.item,row.fields);
        if(row.item)updated++;else created++;
      }catch{failed.push({line:row.line,message:'Не удалось сохранить. Проверьте подключение и повторите импорт.'})}
    });
    if(!active())return;
    const skipped=plan.errors.concat(failed);
    const ignored=plan.rows.length-selected.length;
    plan=null;selected=[];
    $('#shopTransfer').innerHTML=`<p>Добавлено · ${created} &nbsp; Обновлено · ${updated}</p>
      ${ignored?`<p>Оставлено без изменений · ${ignored}</p>`:''}
      ${issues(skipped)}<div class="module-dialog-actions"><button class="module-button primary" data-close>Готово</button></div>`;
    overlay.querySelector('.module-dialog-close').disabled=false;
    shopFilter='';$('#shopSearch').value='';
    await loadShops();
  };
}
function shopCard(x){
  return `<article class="module-card vault-card" data-id="${esc(x.id)}">
    <div class="module-card-top"><h3>${esc(shopTitle(x.address)||x.address)}</h3><div class="vault-card-tools">
    <button class="vault-edit" data-act="edit" aria-label="Изменить магазин «${esc(x.address)}»" title="Изменить"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.2-1 10.7-10.7a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z"/><path d="m14.8 6.2 3 3"/></svg></button></div></div>
    <button class="vault-copy-field" data-act="ip" aria-label="Скопировать IP ${esc(x.ip)}"><span class="vault-field-label">IP</span><span class="vault-field-value">${esc(x.ip)}</span></button>
    <div class="vault-password-row"><button class="vault-copy-field masked" data-act="password" aria-label="Скопировать пароль"><span class="vault-field-label">Пароль</span><span class="vault-field-value" data-password>••••••••••••</span></button>
    <button class="vault-eye" data-act="reveal" aria-label="Показать пароль" aria-pressed="false" title="Показать пароль"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg></button></div></article>`;
}
function shopDialog(item={}){
  hideShopPassword?.();
  dialog(`<h2>${item.id?'Изменить магазин':'Новый магазин'}</h2><form class="module-form" id="shopForm" autocomplete="off">
    <label>Адрес<input name="addr" required maxlength="250" placeholder="МГ64 БЛК Тестовая, 12" value="${esc(item.address??(shopFilter?'МГ'+shopFilter+' ':''))}"></label>
    <small id="shopCityHint" aria-live="polite"></small>
    <div class="module-form-row"><label>IP<input name="ip" required maxlength="45" placeholder="192.168.1.1" value="${esc(item.ip)}"></label>
    <label>${item.id?'Новый пароль':'Пароль'}<input id="shopSecret" autocomplete="new-password" type="password" maxlength="2048" ${item.id?'placeholder="Пусто — без изменений"':'required'}></label></div>
    <div id="moduleError" role="alert"></div><div class="module-dialog-actions">
    ${item.id?'<button type="button" class="module-button" id="shopDelete">Удалить</button>':''}
    <button type="button" class="module-button" data-close>Отмена</button><button class="module-button primary">Сохранить</button></div></form>`);
  const form=$('#shopForm'),owner=uid();
  const address=form.elements.addr;
  address.oninput=()=>{
    const city=shopCities[shopCode(address.value)];
    $('#shopCityHint').textContent=city||'МГ64 — Балаково · МГ73 — Ульяновск';
  };
  address.oninput();address.focus();
  if(!item.id)address.setSelectionRange(address.value.length,address.value.length);
  async function submit(op,fields){
    if(form.dataset.busy||uid()!==owner)return;
    form.dataset.busy='1';
    const controls=form.closest('.module-overlay').querySelectorAll('button,input');
    controls.forEach(b=>b.disabled=true);
    try{
      await shopRpc(op,item,fields);
      if(!form.isConnected||uid()!==owner)return;
      closeDialog();toast(op==='delete'?'Магазин удалён':'Магазин сохранён','success');
      if(op!=='delete'){
        const search=$('#shopSearch');
        if(search)search.value='';
        if(shopFilter)shopFilter=shopCode(fields.addr);
      }
      await loadShops();
    }catch(error){
      if(form.isConnected)formError(error.message==='shop unavailable'?'Карточка изменилась. Откройте раздел заново.':'Не удалось сохранить изменения. Проверьте подключение и IP.');
    }finally{delete form.dataset.busy;controls.forEach(b=>b.disabled=false)}
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const addr=form.elements.addr.value.trim(),ip_text=form.elements.ip.value.trim(),pw=form.querySelector('#shopSecret').value;
    if(!shopTitle(addr))return formError('Укажите адрес магазина');
    if(!ShopExcel.ipKey(ip_text))return formError('Проверьте IP-адрес');
    submit(item.id?'update':'create',{addr,ip_text,pw:pw||null});
  };
  if(item.id)$('#shopDelete').onclick=()=>{if(confirm('Удалить магазин «'+item.address+'» вместе с паролем?'))submit('delete')};
}
async function loadLibrary(requested='library'){const client=ctx().client,owner=uid(),seq=++libraryLoadSeq,search=$('#libSearch')?.value??queries.get('library')??'';const[{data:projects,error:projectError},{data:items,error:itemError}]=await Promise.all([client.from('library_projects').select('*').order('name'),client.from('library_items').select('*').is('deleted_at',null).order('is_favorite',{ascending:false}).order('updated_at',{ascending:false})]);if(mode!==requested||uid()!==owner||seq!==libraryLoadSeq)return;if(projectError||itemError)return dbError(projectError||itemError);libraryProjects=projects||[];library=items||[];if(!libraryProjects.length){const{data,error}=await client.from('library_projects').insert({user_id:owner,name:'Рабочее'}).select().single();if(error)return dbError(error);if(mode!==requested||uid()!==owner||seq!==libraryLoadSeq)return;libraryProjects=[data]}const saved=localStorage.getItem('focus-library-project');currentLibraryProjectId=libraryProjects.some(x=>x.id===saved)?saved:(currentLibraryProjectId&&libraryProjects.some(x=>x.id===currentLibraryProjectId)?currentLibraryProjectId:libraryProjects[0].id);localStorage.setItem('focus-library-project',currentLibraryProjectId);const libraryCount=$('#libraryCount');if(libraryCount)libraryCount.textContent=library.filter(x=>x.project_id===currentLibraryProjectId).length;renderLibrary(search);startLibraryRealtime()}
function queueLibraryRefresh(){clearTimeout(libraryRefreshTimer);libraryRefreshTimer=setTimeout(()=>{libraryRefreshTimer=null;if(mode==='library'&&uid())loadLibrary()},180)}
function stopLibraryRealtime(){libraryLoadSeq++;clearTimeout(libraryRefreshTimer);clearInterval(libraryPoller);libraryRefreshTimer=null;libraryPoller=null;if(libraryChannel){ctx().client?.removeChannel(libraryChannel);libraryChannel=null}}
function startLibraryRealtime(){const client=ctx().client,userId=uid();if(!client||!userId||mode!=='library')return;if(!libraryPoller)libraryPoller=setInterval(()=>{if(document.visibilityState==='visible'&&mode==='library')queueLibraryRefresh()},10000);if(libraryChannel)return;libraryChannel=client.channel(`focus-library-${userId}`).on('postgres_changes',{event:'*',schema:'public',table:'library_items',filter:`user_id=eq.${userId}`},queueLibraryRefresh).on('postgres_changes',{event:'*',schema:'public',table:'library_projects',filter:`user_id=eq.${userId}`},queueLibraryRefresh).subscribe()}
function renderLibrary(q=''){const term=q.trim().toLowerCase(),rows=library.filter(x=>x.project_id===currentLibraryProjectId&&(!term||[x.title,x.description,x.content,x.language,(x.tags||[]).join(' ')].join(' ').toLowerCase().includes(term)));$('#board').innerHTML=`<div class="module-shell"><div class="module-hero"><div><div class="module-kicker">CodeBridge внутри Focus</div><h2>Библиотека решений</h2><p>Код, формулы Excel, SQL и рабочие заготовки — рядом с задачами.</p></div><div class="module-actions library-actions"><div class="library-project-picker"><select class="module-select" id="libProject" aria-label="Проект библиотеки">${libraryProjects.map(x=>`<option value="${x.id}" ${x.id===currentLibraryProjectId?'selected':''}>${esc(x.name)}</option>`).join('')}</select><button class="module-button icon-button" id="libProjectNew" title="Новый проект" aria-label="Новый проект">＋</button><button class="module-button icon-button danger-icon" id="libProjectDelete" title="Удалить выбранный проект" aria-label="Удалить выбранный проект">×</button></div><input class="module-input module-search" id="libSearch" placeholder="Найти код, тег или формулу"><button class="module-button" id="libImport">Импорт JSON</button><button class="module-button primary" id="libNew">＋ Добавить</button><input type="file" id="libFile" accept="application/json,.json" hidden></div></div><div class="module-grid" id="libGrid">${rows.length?rows.map(libraryCard).join(''):`<div class="module-empty"><h3>В этом проекте пока пусто</h3><p>Добавьте первую формулу, макрос или SQL-запрос.</p></div>`}</div></div>`;$('#libSearch').value=q;$('#libSearch').oninput=e=>renderLibrary(e.target.value);$('#libProject').onchange=e=>{currentLibraryProjectId=e.target.value;localStorage.setItem('focus-library-project',currentLibraryProjectId);renderLibrary()};$('#libProjectNew').onclick=libraryProjectDialog;$('#libProjectDelete').onclick=libraryProjectDeleteDialog;$('#libNew').onclick=()=>libraryDialog();$('#libImport').onclick=()=>$('#libFile').click();$('#libFile').onchange=e=>previewLibraryImport(e.target.files[0]);$('#libGrid').onclick=libraryAction}
function libraryTimestamp(value){const d=new Date(value);if(Number.isNaN(d.getTime()))return '';return `${d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}<span>${d.toLocaleDateString('ru-RU')}</span>`}
function libraryCard(x){const count=(x.image_paths||[]).length;return `<article class="module-card library-card" data-id="${x.id}"><div class="module-card-top"><h3>${esc(x.title)}</h3><div class="module-card-tools">${count?`<button class="image-count" data-act="images" title="Открыть изображения" aria-label="Открыть изображения: ${count}">▧ ${count}</button>`:''}<button class="star ${x.is_favorite?'on':''}" data-act="star" title="Избранное" aria-label="${x.is_favorite?'Убрать из избранного':'Добавить в избранное'}">★</button></div></div>${x.updated_at?`<div class="library-updated" title="Последнее сохранение">${libraryTimestamp(x.updated_at)}</div>`:''}${x.description?`<p>${esc(x.description)}</p>`:''}<pre class="module-code">${esc(x.content)}</pre><div class="module-card-foot"><button data-act="copy">Код</button>${count?'<button data-act="copy-image">Изображение</button>':''}<button data-act="edit">Изменить</button></div></article>`}
async function libraryImagePng(path){const{data,error}=await ctx().client.storage.from('focus-library-images').createSignedUrl(path,3600);if(error||!data?.signedUrl)throw error||Error('Не удалось получить изображение');const blob=await fetch(data.signedUrl).then(r=>{if(!r.ok)throw Error('Не удалось загрузить изображение');return r.blob()}),bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close?.();return new Promise((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(Error('Не удалось подготовить изображение')),'image/png'))}
async function copyLibraryItem(item){try{await navigator.clipboard.writeText(String(item.content||''));toast('Код скопирован','success')}catch{toast('Браузер не разрешил копирование')}}
async function copyLibraryImage(item){try{if(!window.ClipboardItem||!navigator.clipboard?.write||!item.image_paths?.[0])throw Error();const png=await libraryImagePng(item.image_paths[0]);await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);toast((item.image_paths?.length||0)>1?'Первое изображение скопировано':'Изображение скопировано','success')}catch{toast('Не удалось скопировать изображение — откройте его и сохраните')}}
async function libraryAction(e){const b=e.target.closest('button'),card=e.target.closest('[data-id]');if(!card)return;const item=library.find(x=>x.id===card.dataset.id);if(!item)return;if(!b)return libraryDialog(item);if(b.dataset.act==='copy')return copyLibraryItem(item);if(b.dataset.act==='copy-image')return copyLibraryImage(item);if(b.dataset.act==='edit')return libraryDialog(item);if(b.dataset.act==='images')return imageViewer(item);if(b.dataset.act==='star'){await ctx().client.from('library_items').update({is_favorite:!item.is_favorite}).eq('id',item.id);loadLibrary()}}
function libraryRowsFor(q=''){const term=q.trim().toLowerCase();return library.filter(x=>x.project_id===currentLibraryProjectId&&(!term||[x.title,x.description,x.content,x.language,(x.tags||[]).join(' ')].join(' ').toLowerCase().includes(term)))}
function toggleLibrarySelection(id,shift=false){const ids=libraryRowsFor($('#libSearch')?.value||'').map(x=>x.id),from=ids.indexOf(libraryLastSelectedId),to=ids.indexOf(id);if(shift&&from>=0&&to>=0)ids.slice(Math.min(from,to),Math.max(from,to)+1).forEach(x=>librarySelectedIds.add(x));else if(librarySelectedIds.has(id))librarySelectedIds.delete(id);else librarySelectedIds.add(id);libraryLastSelectedId=id;renderLibrary($('#libSearch')?.value||'')}
async function copyLibraryBatch(){const items=[...librarySelectedIds].map(id=>library.find(x=>x.id===id)).filter(Boolean);if(!items.length)return;const text=items.map(x=>`${x.title}\n${String(x.content||'').replace(/[\r\n]+$/,'')}`).join('\n\n');try{await navigator.clipboard.writeText(text);toast(`Скопировано карточек: ${items.length}`,'success');resetLibrarySelection();renderLibrary($('#libSearch')?.value||'')}catch{toast('Браузер не разрешил копирование')}}
const baseLibraryCard=libraryCard;
libraryCard=function(x){const order=[...librarySelectedIds].indexOf(x.id)+1,card=baseLibraryCard(x);if(!librarySelectionMode)return card;return card.replace(`<article class="module-card library-card" data-id="${x.id}">`,`<article class="module-card library-card library-select-card ${order?'is-selected':''}" data-id="${x.id}"><button type="button" class="library-select" data-act="select" aria-pressed="${!!order}" aria-label="${order?'Убрать из выбора':'Выбрать'} «${esc(x.title)}">${order||''}</button>`)};
const baseLibraryAction=libraryAction;
libraryAction=async function(e){const card=e.target.closest('[data-id]'),button=e.target.closest('button');if(librarySelectionMode&&card&&(!button||button.dataset.act==='select'))return toggleLibrarySelection(card.dataset.id,e.shiftKey);return baseLibraryAction(e)};
const baseRenderLibrary=renderLibrary;
renderLibrary=function(q=''){baseRenderLibrary(q);const actions=$('#libNew')?.parentElement,grid=$('#libGrid');if(!actions||!grid)return;const select=document.createElement('button');select.id='libSelect';select.className=`module-button library-select-toggle ${librarySelectionMode?'is-active':''}`;select.type='button';select.setAttribute('aria-pressed',String(librarySelectionMode));select.textContent=librarySelectionMode?'× Выбор':'▣ Выбрать';select.title=librarySelectionMode?'Завершить выбор':'Выбрать несколько карточек';actions.insertBefore(select,$('#libNew'));select.onclick=()=>{librarySelectionMode=!librarySelectionMode;librarySelectedIds.clear();libraryLastSelectedId=null;renderLibrary(q)};grid.classList.toggle('library-selecting',librarySelectionMode);const search=$('#libSearch');search.oninput=e=>{const caret=e.target.selectionStart,value=e.target.value;renderLibrary(value);const next=$('#libSearch');next.focus();next.setSelectionRange(caret,caret)};$('#libProject').onchange=e=>{currentLibraryProjectId=e.target.value;localStorage.setItem('focus-library-project',currentLibraryProjectId);resetLibrarySelection();renderLibrary()};if(!librarySelectionMode||!librarySelectedIds.size)return;const rows=libraryRowsFor(q),hidden=[...librarySelectedIds].filter(id=>!rows.some(x=>x.id===id)).length,bar=document.createElement('div');bar.className='library-batch-bar';bar.setAttribute('role','region');bar.setAttribute('aria-label','Действия с выбранными карточками');bar.innerHTML=`<div class="library-batch-count"><strong>${librarySelectedIds.size}</strong><span>${librarySelectedIds.size===1?'карточка выбрана':'карточки выбраны'}<small>${hidden?`${hidden} скрыто фильтром`:'В порядке выбора'}</small></span></div><div class="library-batch-actions"><button type="button" class="module-button" id="libSelectVisible">Выбрать найденные</button><button type="button" class="module-button primary" id="libBatchCopy">Скопировать название + код</button><button type="button" class="module-button icon-button" id="libBatchCancel" aria-label="Снять выбор" title="Снять выбор">×</button></div>`;$('.module-shell').append(bar);$('#libSelectVisible').onclick=()=>{rows.forEach(x=>librarySelectedIds.add(x.id));renderLibrary(q)};$('#libBatchCopy').onclick=copyLibraryBatch;$('#libBatchCancel').onclick=()=>{resetLibrarySelection();renderLibrary(q)}};
function libraryProjectDialog(){dialog(`<h2>Новый проект библиотеки</h2><form class="module-form" id="moduleForm"><label>Название<input name="name" required maxlength="80" autofocus></label><div id="moduleError"></div><div class="module-dialog-actions"><button type="button" class="module-button" data-close>Отмена</button><button class="module-button primary">Создать</button></div></form>`);$('#moduleForm').onsubmit=async e=>{e.preventDefault();const name=new FormData(e.target).get('name').trim();if(libraryProjects.some(x=>x.name.toLowerCase()===name.toLowerCase()))return formError('Такой проект уже существует');const{data,error}=await ctx().client.from('library_projects').insert({user_id:uid(),name}).select().single();if(error)return formError(error.message);currentLibraryProjectId=data.id;localStorage.setItem('focus-library-project',data.id);closeDialog();loadLibrary()}}
function libraryProjectDeleteDialog(){const project=libraryProjects.find(x=>x.id===currentLibraryProjectId),count=library.filter(x=>x.project_id===currentLibraryProjectId).length;if(!project)return;if(libraryProjects.length===1)return toast('Нельзя удалить единственный проект');if(count)return dialog(`<h2>Проект не пуст</h2><p class="module-note">В проекте «${esc(project.name)}» ${count} ${count===1?'карточка':'карточки'}. Сначала перенесите или удалите их — содержимое проекта не будет удалено автоматически.</p><div class="module-dialog-actions"><button class="module-button primary" data-close>Понятно</button></div>`);dialog(`<h2>Удалить проект?</h2><p class="module-note">Пустой проект «${esc(project.name)}» будет удалён без возможности восстановления.</p><div id="moduleError"></div><div class="module-dialog-actions"><button class="module-button" data-close>Отмена</button><button class="module-button danger" id="confirmProjectDelete">Удалить</button></div>`);$('#confirmProjectDelete').onclick=async e=>{e.currentTarget.disabled=true;const{error}=await ctx().client.from('library_projects').delete().eq('id',project.id);if(error){e.currentTarget.disabled=false;return formError(error.message)}const next=libraryProjects.find(x=>x.id!==project.id);currentLibraryProjectId=next.id;localStorage.setItem('focus-library-project',next.id);closeDialog();toast('Проект удалён');loadLibrary()}}
function clearPendingImages(){pendingImages.forEach(x=>URL.revokeObjectURL(x.url));pendingImages=[];removedImages.clear()}
function attachmentMarkup(item){return `<section class="library-attachments"><div class="attachment-head"><div><strong>Изображения</strong><span>До 10 файлов, не более 10 МБ каждый</span></div><button type="button" class="module-button" id="chooseImages">＋ Выбрать</button></div><input id="imageFiles" type="file" accept="image/*" multiple hidden><div class="attachment-drop" id="attachmentDrop">Вставьте изображение через ⌘V / Ctrl+V или перетащите сюда</div><div class="attachment-grid" id="attachmentGrid">${(item.image_paths||[]).map((path,i)=>`<div class="attachment-tile existing" data-path="${esc(path)}"><div class="attachment-placeholder">${i+1}</div><button type="button" data-remove-path="${esc(path)}" aria-label="Удалить изображение">×</button></div>`).join('')}</div></section>`}
function libraryDialog(item={}){clearPendingImages();dialog(`<h2>${item.id?'Изменить':'Новая'} запись</h2><form class="module-form" id="moduleForm"><label>Название<input name="title" required maxlength="160" value="${esc(item.title||'')}"></label><label>Код или формула<textarea name="content" required>${esc(item.content||'')}</textarea></label>${attachmentMarkup(item)}<div id="moduleError"></div><div class="module-dialog-actions">${item.id?'<button type="button" class="module-button" id="moduleDelete">Удалить</button>':''}<button type="button" class="module-button" data-close>Отмена</button><button class="module-button primary">Сохранить</button></div></form>`);bindAttachments(item);$('#moduleForm').onsubmit=e=>saveLibraryItem(e,item);$('#moduleDelete')?.addEventListener('click',async()=>{if(item.image_paths?.length)await ctx().client.storage.from('focus-library-images').remove(item.image_paths);await ctx().client.from('library_items').update({deleted_at:new Date().toISOString(),image_paths:[]}).eq('id',item.id);clearPendingImages();closeDialog();loadLibrary()})}
function bindAttachments(item){const form=$('#moduleForm'),input=$('#imageFiles'),drop=$('#attachmentDrop');$('#chooseImages').onclick=()=>input.click();input.onchange=e=>addImageFiles(e.target.files,item);form.addEventListener('paste',e=>{const files=[...(e.clipboardData?.files||[])].filter(x=>x.type.startsWith('image/'));if(files.length){e.preventDefault();addImageFiles(files,item)}});['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('over')}));['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('over')}));drop.addEventListener('drop',e=>addImageFiles(e.dataTransfer.files,item));$('#attachmentGrid').onclick=e=>{const remove=e.target.closest('button'),pending=e.target.closest('[data-pending]'),existing=e.target.closest('[data-path]');if(remove&&pending){const id=pending.dataset.pending,p=pendingImages.find(x=>x.id===id);if(p)URL.revokeObjectURL(p.url);pendingImages=pendingImages.filter(x=>x.id!==id);pending.remove()}else if(remove&&existing){removedImages.add(existing.dataset.path);existing.remove()}else if(pending){window.open(pendingImages.find(x=>x.id===pending.dataset.pending)?.url,'_blank','noopener')}else if(existing){imageViewer(item,existing.dataset.path)}};hydrateAttachmentImages()}
function addImageFiles(files,item){const accepted=[...files].filter(x=>x.type.startsWith('image/')),kept=(item.image_paths||[]).length-removedImages.size;for(const file of accepted){if(kept+pendingImages.length>=10){toast('На одну карточку можно добавить до 10 изображений');break}if(file.size>10*1024*1024){toast(`${file.name}: файл больше 10 МБ`);continue}const p={id:crypto.randomUUID(),file,url:URL.createObjectURL(file)};pendingImages.push(p);$('#attachmentGrid').insertAdjacentHTML('beforeend',`<div class="attachment-tile" data-pending="${p.id}"><img src="${p.url}" alt=""><button type="button" aria-label="Удалить изображение">×</button></div>`)}}
async function hydrateAttachmentImages(){for(const tile of document.querySelectorAll('.attachment-tile.existing')){const{data}=await ctx().client.storage.from('focus-library-images').createSignedUrl(tile.dataset.path,3600);if(data?.signedUrl)tile.querySelector('.attachment-placeholder').outerHTML=`<img src="${data.signedUrl}" alt="">`}}
async function saveLibraryItem(e,item){e.preventDefault();const submit=e.submitter;submit.disabled=true;submit.textContent='Сохраняем…';const project=libraryProjects.find(x=>x.id===(item.project_id||currentLibraryProjectId)),f=new FormData(e.target),base={user_id:uid(),project_id:project.id,project_label:project.name,title:f.get('title').trim(),language:item.language||'text',description:item.description||'',content:f.get('content'),tags:item.tags||[]};let saved,uploaded=[];try{const query=item.id?ctx().client.from('library_items').update(base).eq('id',item.id):ctx().client.from('library_items').insert({...base,image_paths:[]});const{data,error}=await query.select().single();if(error)throw error;saved=data;for(const p of pendingImages){const ext=(p.file.name.split('.').pop()||p.file.type.split('/')[1]||'png').replace(/[^a-z0-9]/gi,'').toLowerCase();const path=`${uid()}/${saved.id}/${crypto.randomUUID()}.${ext}`;const{error:uploadError}=await ctx().client.storage.from('focus-library-images').upload(path,p.file,{contentType:p.file.type,upsert:false});if(uploadError)throw uploadError;uploaded.push(path)}const kept=(item.image_paths||[]).filter(x=>!removedImages.has(x)),image_paths=[...kept,...uploaded];const{error:updateError}=await ctx().client.from('library_items').update({image_paths}).eq('id',saved.id);if(updateError)throw updateError;if(removedImages.size)await ctx().client.storage.from('focus-library-images').remove([...removedImages]);clearPendingImages();currentLibraryProjectId=base.project_id;closeDialog();toast('Карточка сохранена');loadLibrary()}catch(error){if(uploaded.length)await ctx().client.storage.from('focus-library-images').remove(uploaded);submit.disabled=false;submit.textContent='Повторить';formError(error.message)}}
async function imageViewer(item,onlyPath){const paths=item.image_paths||[],initial=onlyPath?paths.indexOf(onlyPath):0;if(!paths.length)return;let index=Math.max(0,initial),keyHandler;const overlay=createDialog(`<div class="viewer-head"><div class="viewer-title"><h2>${esc(item.title)}</h2><span class="viewer-count" aria-live="polite"></span></div></div><div class="image-viewer image-viewer-single">${paths.length>1?'<button type="button" class="viewer-nav viewer-prev" aria-label="Предыдущее изображение" title="Предыдущее изображение"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>':''}<figure><div class="viewer-loading">Загрузка…</div><img alt="" hidden><figcaption><button type="button" class="module-button" data-copy-image>Скопировать</button><button type="button" class="module-button" data-open-image>Открыть</button></figcaption></figure>${paths.length>1?'<button type="button" class="viewer-nav viewer-next" aria-label="Следующее изображение" title="Следующее изображение"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>':''}</div>`,{id:'imageViewerOverlay',overlayClass:'image-viewer-overlay',onClose:()=>{document.removeEventListener('keydown',keyHandler);document.getElementById('imageViewerOverlay')?.remove()}}),figure=overlay.querySelector('.image-viewer figure'),image=figure.querySelector('img'),loading=figure.querySelector('.viewer-loading'),count=overlay.querySelector('.viewer-count'),copy=figure.querySelector('[data-copy-image]'),open=figure.querySelector('[data-open-image]'),prev=overlay.querySelector('.viewer-prev'),next=overlay.querySelector('.viewer-next'),urls=await Promise.all(paths.map(async path=>{const{data}=await ctx().client.storage.from('focus-library-images').createSignedUrl(path,3600);return data?.signedUrl||''}));const show=nextIndex=>{index=(nextIndex+paths.length)%paths.length;const url=urls[index];count.textContent=paths.length>1?`${index+1} / ${paths.length}`:'';image.hidden=!url;loading.hidden=Boolean(url);if(url){image.src=url;image.alt=`${item.title} — изображение ${index+1} из ${paths.length}`}else loading.textContent='Не удалось загрузить изображение';copy.disabled=!url;open.disabled=!url;copy.onclick=()=>copyImage(url);open.onclick=()=>window.open(url,'_blank','noopener')};prev?.addEventListener('click',()=>show(index-1));next?.addEventListener('click',()=>show(index+1));keyHandler=e=>{if(e.key==='ArrowLeft'&&paths.length>1){e.preventDefault();show(index-1)}if(e.key==='ArrowRight'&&paths.length>1){e.preventDefault();show(index+1)}};document.addEventListener('keydown',keyHandler);show(index)}
async function copyImage(url){try{if(!window.ClipboardItem)throw Error();const blob=await fetch(url).then(r=>r.blob()),bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);toast('Изображение скопировано','success')}catch{toast('Не удалось скопировать — откройте изображение и сохраните его')}}

function canonicalLibrary(x){const norm=s=>String(s??'').normalize('NFC').replace(/\r\n?/g,'\n').trim();return `${norm(x.title).toLowerCase().replace(/\s+/g,' ')}\0${norm(x.language).toLowerCase()}\0${norm(x.content)}`}
async function previewLibraryImport(file){if(!file)return;try{const raw=JSON.parse(await file.text());if(!Array.isArray(raw))throw Error('В файле должен быть массив карточек CodeBridge');const allowed=new Set(['vba','excel','javascript','python','sql','html','css','json','powershell','batch','text','other']),known=new Set(library.map(canonicalLibrary)),seen=new Set(),fresh=[],project=libraryProjects.find(x=>x.id===currentLibraryProjectId);let duplicates=0,invalid=0,withImages=0;raw.forEach((r,i)=>{if(!r||typeof r!=='object'){invalid++;return}if(Array.isArray(r.image_paths)&&r.image_paths.length)withImages++;const language=String(r.language||'text').toLowerCase(),row={user_id:uid(),project_id:currentLibraryProjectId,title:String(r.title||'Без названия').trim().slice(0,160)||'Без названия',description:String(r.description||''),content:String(r.code??r.content??''),language:allowed.has(language)?language:'other',tags:Array.isArray(r.tags)?[...new Set(r.tags.map(x=>String(x).trim()).filter(Boolean))].slice(0,50):[],project_label:project?.name||'',link_url:'',image_paths:[],is_favorite:Boolean(r.is_favorite),sort_order:i};const key=canonicalLibrary(row);if(known.has(key)||seen.has(key)){duplicates++;return}seen.add(key);fresh.push(row)});dialog(`<h2>Импорт из CodeBridge</h2><div class="import-summary"><div><strong>${fresh.length}</strong><span>новых</span></div><div><strong>${duplicates}</strong><span>дублей</span></div><div><strong>${invalid}</strong><span>ошибок</span></div></div><p class="module-note">Карточки попадут в проект «${esc(project?.name||'')}». Дубли будут пропущены.${withImages?` В ${withImages} карточках есть старые изображения — их файлы нужно добавить заново.`:''}</p><div id="moduleError"></div><div class="module-dialog-actions"><button class="module-button" data-close>Отмена</button><button class="module-button primary" id="confirmImport" ${fresh.length?'':'disabled'}>Импортировать</button></div>`);$('#confirmImport').onclick=()=>importLibraryRows(fresh)}catch(e){toast(`Не удалось прочитать файл: ${e.message}`)}}
async function importLibraryRows(rows){const button=$('#confirmImport');button.disabled=true;button.textContent='Импортируем…';const{error}=await ctx().client.from('library_items').insert(rows);if(error){button.disabled=false;button.textContent='Повторить';return formError(error.message)}closeDialog();toast(`Добавлено карточек: ${rows.length}`);loadLibrary()}

const enc=new TextEncoder(),dec=new TextDecoder(),b64=a=>{let s='';for(const n of a)s+=String.fromCharCode(n);return btoa(s)},unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function derive(password,salt,it){const m=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:it,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function importVaultKey(raw){try{return await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},true,['encrypt','decrypt'])}finally{raw.fill(0)}}
async function crypt(key,bytes,aad){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},key,bytes);return{iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))}}
async function decrypt(key,e,aad){return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(e.iv),additionalData:enc.encode(aad)},key,unb64(e.ciphertext)))}
async function loadVault(requested='vault'){const{data,error}=await ctx().client.from('vault_profiles').select('*').eq('user_id',uid()).maybeSingle();if(mode!==requested)return;if(error)return dbError(error);vaultProfile=data;if(!vaultProfile)return renderVaultGate('create');if(!vaultKey)await restoreVaultSession();if(!vaultKey)return renderVaultGate('unlock');await loadVaultItems()}
function renderVaultGate(kind){const isCreate=kind==='create';$('#board').innerHTML=`<div class="module-shell"><div class="module-hero"><div><div class="module-kicker">Зашифровано на устройстве</div><h2>Доступы</h2><p>Логины и пароли синхронизируются, но расшифровываются только в вашем браузере.</p></div></div><div class="vault-gate"><h3>${isCreate?'Создайте защищённое хранилище':'Хранилище заблокировано'}</h3><p>${isCreate?'Придумайте отдельный мастер-пароль не короче 12 символов. Восстановить его невозможно.':'Введите мастер-пароль. Он не отправляется в Focus или Supabase.'}</p><div class="vault-gate-actions"><button class="module-button primary" id="vaultGate">${isCreate?'Создать хранилище':'Разблокировать'}</button>${isCreate?'':`<button type="button" class="vault-question-trigger" id="vaultQuestion"><span>Не хочется вводить пароль?</span>Ответить на вопрос <b>→</b></button>`}</div></div></div>`;$('#vaultGate').onclick=()=>vaultPasswordDialog(kind);$('#vaultQuestion')?.addEventListener('click',vaultQuestionDialog)}
function vaultPasswordDialog(kind){dialog(`<h2>${kind==='create'?'Новый мастер-пароль':'Разблокировка'}</h2><form class="module-form" id="moduleForm"><label>Мастер-пароль<input type="password" autocomplete="current-password" id="vaultMaster" required></label>${kind==='create'?'<label>Повторите пароль<input type="password" autocomplete="new-password" id="vaultConfirm" required></label>':''}<div id="moduleError"></div><div class="module-dialog-actions"><button type="button" class="module-button" data-close>Отмена</button><button class="module-button primary">Продолжить</button></div></form>`);$('#moduleForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,p=form.querySelector('#vaultMaster').value;if(p.length<12)return formError('Минимум 12 символов');if(kind==='create'&&p!==form.querySelector('#vaultConfirm').value)return formError('Пароли не совпадают');form.querySelector('.primary').disabled=true;kind==='create'?await createVault(p):await unlockVault(p)}}
function vaultQuestionDialog(){const gate=$('#board .vault-gate');if(!gate)return;gate.classList.add('vault-question-gate');gate.innerHTML=`<button type="button" class="vault-question-close" id="vaultQuestionClose" aria-label="Вернуться к разблокировке" title="Вернуться к разблокировке">×</button><div class="vault-question-stage"><h2>Дарья Александровна - лучший руководитель,<br>которого вы встречали в своей жизни?</h2><div class="vault-question-answers" id="vaultQuestionAnswers"><button type="button" class="vault-question-yes" id="vaultQuestionYes">Да</button><button type="button" class="vault-question-no" id="vaultQuestionNo">Нет</button><div class="vault-question-result" id="vaultQuestionResult"></div></div></div>`;$('#vaultQuestionClose').onclick=()=>renderVaultGate('unlock');const answers=$('#vaultQuestionAnswers'),yes=$('#vaultQuestionYes'),no=$('#vaultQuestionNo'),result=$('#vaultQuestionResult');let position={x:144,y:0},timer=0;const setNo=(x,y)=>{const bounds=answers.getBoundingClientRect(),button=no.getBoundingClientRect(),pad=5,maxX=Math.max(pad,bounds.width-button.width-pad),maxY=Math.max(pad,bounds.height-button.height-pad);position={x:Math.max(pad,Math.min(maxX,x)),y:Math.max(pad,Math.min(maxY,y))};no.style.left=`${position.x}px`;no.style.top=`${position.y}px`};const escape=(pointerX,pointerY)=>{const area=answers.getBoundingClientRect(),button=no.getBoundingClientRect(),pad=5,maxX=Math.max(pad,area.width-button.width-pad),maxY=Math.max(pad,area.height-button.height-pad),spots=[[pad,pad],[maxX*.5,pad],[maxX,pad],[pad,maxY*.5],[maxX*.5,maxY*.5],[maxX,maxY*.5],[pad,maxY],[maxX*.5,maxY],[maxX,maxY]];const next=spots.map(([x,y])=>{const centerX=area.left+x+button.width/2,centerY=area.top+y+button.height/2;return{x,y,score:Math.hypot(centerX-pointerX,centerY-pointerY)-Math.hypot(x-position.x,y-position.y)*.34}}).filter(candidate=>Math.hypot(candidate.x-position.x,candidate.y-position.y)>35).sort((a,b)=>b.score-a.score)[0];if(next)setNo(next.x,next.y)};const scheduleEscape=(x,y,delay=0)=>{if(timer)return;timer=setTimeout(()=>{timer=0;escape(x,y)},delay)};const evade=e=>{const rect=no.getBoundingClientRect(),nearestX=Math.max(rect.left,Math.min(e.clientX,rect.right)),nearestY=Math.max(rect.top,Math.min(e.clientY,rect.bottom));if(Math.hypot(e.clientX-nearestX,e.clientY-nearestY)<158)scheduleEscape(e.clientX,e.clientY)};requestAnimationFrame(()=>setNo(144,0));answers.addEventListener('mousemove',evade);no.addEventListener('mouseenter',e=>scheduleEscape(e.clientX,e.clientY,35));no.addEventListener('pointerdown',e=>{e.preventDefault();scheduleEscape(e.clientX,e.clientY)});no.addEventListener('click',e=>e.preventDefault());no.addEventListener('focus',()=>{const area=answers.getBoundingClientRect();escape(area.left+area.width*.25,area.top+area.height*.35)});yes.addEventListener('click',()=>{yes.disabled=true;yes.textContent='Подтверждено';no.hidden=true;result.innerHTML=`<span>Уверен, ей было бы приятно знать об этом…<br>А теперь вернись и введи пароль!</span><button type="button" class="vault-question-return" id="vaultQuestionReturn">Вернуться</button>`;result.classList.add('is-visible');$('#vaultQuestionReturn').onclick=()=>vaultPasswordDialog('unlock')})}
async function createVault(password){try{const salt=crypto.getRandomValues(new Uint8Array(16)),iterations=600000,kek=await derive(password,salt,iterations),raw=crypto.getRandomValues(new Uint8Array(32)),wrapped=await crypt(kek,raw,`focus:vault-key:v1:${uid()}`),key=await importVaultKey(raw),verifier=await crypt(key,enc.encode('FOCUS_VAULT_VERIFIER_V1'),`focus:vault-verifier:v1:${uid()}`),row={user_id:uid(),version:1,kdf:{name:'PBKDF2',hash:'SHA-256',iterations,salt:b64(salt)},wrapped_key:wrapped,verifier};const{error}=await ctx().client.from('vault_profiles').insert(row);if(error)throw error;vaultProfile=row;vaultKey=key;await saveVaultSession();closeDialog();armLock();loadVaultItems()}catch(e){formError(e.message)}}
async function unlockVault(password){try{const k=vaultProfile.kdf,kek=await derive(password,unb64(k.salt),k.iterations),raw=await decrypt(kek,vaultProfile.wrapped_key,`focus:vault-key:v1:${uid()}`),candidate=await importVaultKey(raw),proof=dec.decode(await decrypt(candidate,vaultProfile.verifier,`focus:vault-verifier:v1:${uid()}`));if(proof!=='FOCUS_VAULT_VERIFIER_V1')throw Error();vaultKey=candidate;await saveVaultSession();closeDialog();armLock();loadVaultItems()}catch{formError('Неверный мастер-пароль')}}
async function saveVaultSession(){const raw=new Uint8Array(await crypto.subtle.exportKey('raw',vaultKey));vaultExpiresAt=Date.now()+VAULT_SESSION_MS;try{sessionStorage.setItem(VAULT_SESSION_KEY,JSON.stringify({userId:uid(),key:b64(raw),expiresAt:vaultExpiresAt}))}finally{raw.fill(0)}}
async function restoreVaultSession(){let saved;try{saved=JSON.parse(sessionStorage.getItem(VAULT_SESSION_KEY)||'null')}catch{}if(!saved||saved.userId!==uid()||!Number.isFinite(saved.expiresAt)||saved.expiresAt<=Date.now()){clearVaultSession();return false}try{vaultKey=await importVaultKey(unb64(saved.key));const proof=dec.decode(await decrypt(vaultKey,vaultProfile.verifier,`focus:vault-verifier:v1:${uid()}`));if(proof!=='FOCUS_VAULT_VERIFIER_V1')throw Error();vaultExpiresAt=saved.expiresAt;armLock();return true}catch{vaultKey=null;clearVaultSession();return false}}
function clearVaultSession(){vaultExpiresAt=0;try{sessionStorage.removeItem(VAULT_SESSION_KEY)}catch{}}
function vaultSessionMatchesUser(){try{const saved=JSON.parse(sessionStorage.getItem(VAULT_SESSION_KEY)||'null');return Boolean(uid()&&saved?.userId===uid()&&saved.expiresAt>Date.now())}catch{return false}}
function armLock(){clearTimeout(lockTimer);if(!vaultKey)return;const remaining=vaultExpiresAt-Date.now();if(remaining<=0)return lockVault();lockTimer=setTimeout(lockVault,remaining)}
function clearVaultMemory(){cancelVaultDrag();clearTimeout(lockTimer);lockTimer=null;vaultKey=null;vaultItems=[];revealTimers.forEach(clearTimeout);revealTimers.clear()}
function lockVault(){queries.delete('vault');clearVaultMemory();clearVaultSession();if(mode==='vault')closeDialog();if(mode==='vault')renderVaultGate('unlock')}
async function loadVaultItems(){const owner=uid();const{data,error}=await ctx().client.from('vault_items').select('*').is('deleted_at',null).order('sort_order',{ascending:true}).order('updated_at',{ascending:false}).order('id',{ascending:true});if(mode!=='vault'||uid()!==owner||!vaultKey)return;if(error)return dbError(error);vaultRows=data||[];vaultItems=[];let bad=0;for(const row of vaultRows)try{vaultItems.push({...JSON.parse(dec.decode(await decrypt(vaultKey,row.envelope,`focus:vault-item:v1:${owner}:${row.id}`))),id:row.id})}catch{bad++}if(mode==='vault'&&uid()===owner&&vaultKey)renderVault(bad)}
function renderVault(bad=0){$('#board').innerHTML=`<div class="module-shell"><div class="module-hero"><div><div class="module-kicker">Локальное расшифрование · AES-GCM</div><h2>Доступы</h2><p>Быстро копируйте логин или пароль. Секреты не участвуют в общем поиске.</p></div><div class="module-actions"><input class="module-input module-search" id="vaultSearch" placeholder="Найти сервис"><button class="module-button primary" id="vaultNew">＋ Добавить</button></div></div><div class="vault-toolbar"><span class="vault-health">● Хранилище разблокировано</span><button class="module-button" id="vaultLock">Заблокировать</button></div>${bad?`<div class="module-error">Не удалось расшифровать записей: ${bad}</div>`:''}<div class="module-grid vault-grid" id="vaultGrid"></div></div>`;$('#vaultSearch').value=queries.get('vault')||'';drawVault();$('#vaultSearch').oninput=drawVault;$('#vaultNew').onclick=()=>vaultItemDialog();$('#vaultLock').onclick=lockVault;$('#vaultGrid').onclick=vaultAction;$('#vaultGrid').addEventListener('pointerdown',vaultPointerDown);armLock()}
function drawVault(){cancelVaultDrag();const term=($('#vaultSearch')?.value||'').toLowerCase(),items=vaultItems.filter(x=>!term||[x.title,x.username].join(' ').toLowerCase().includes(term)),grid=$('#vaultGrid');if(!grid)return;grid.classList.toggle('vault-reorder-disabled',!!term);grid.innerHTML=items.length?items.map(x=>`<article class="module-card vault-card" data-id="${x.id}"><div class="module-card-top"><h3>${esc(x.title)}</h3><div class="vault-card-tools">${x.url?'<button type="button" class="vault-open" data-act="open">Открыть сайт</button>':''}<button type="button" class="vault-edit" data-act="edit" aria-label="Изменить доступ «${esc(x.title)}»" title="Изменить"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.2-1 10.7-10.7a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z"/><path d="m14.8 6.2 3 3"/></svg></button></div></div><button type="button" class="vault-copy-field" data-act="login" aria-label="Скопировать логин"><span class="vault-field-label">Логин</span><span class="vault-field-value">${esc(x.username||'Не указан')}</span></button><div class="vault-password-row"><button type="button" class="vault-copy-field masked" data-act="password" aria-label="Скопировать пароль"><span class="vault-field-label">Пароль</span><span class="vault-field-value" data-password>••••••••••••</span></button><button type="button" class="vault-eye" data-act="reveal" aria-label="Показать пароль" aria-pressed="false" title="Показать пароль"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg></button></div></article>`).join(''):'<div class="module-empty"><h3>Нет карточек</h3><p>Добавьте первый доступ.</p></div>'}
function vaultCanStartDrag(e,card,grid){return !vaultDrag&&!grid.classList.contains('vault-reorder-disabled')&&vaultKey&&mode==='vault'&&e.button===0&&!e.target.closest('button,a,input,textarea,select,label,[contenteditable="true"]')&&card&&!card.classList.contains('vault-dragging')}
function vaultPointerDown(e){const grid=e.currentTarget,card=e.target.closest('.vault-card');if(!vaultCanStartDrag(e,card,grid))return;const drag={id:card.dataset.id,card,grid,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY,offsetX:0,offsetY:0,started:false,moved:false,longPress:0,originNext:card.nextSibling};vaultDrag=drag;drag.onMove=event=>vaultPointerMove(event);drag.onUp=event=>endVaultDrag(event);drag.onCancel=()=>cancelVaultDrag();window.addEventListener('pointermove',drag.onMove,{passive:false});window.addEventListener('pointerup',drag.onUp);window.addEventListener('pointercancel',drag.onCancel);if(e.pointerType==='touch')drag.longPress=setTimeout(()=>startVaultDrag(drag),420)}
function vaultPointerMove(e){const drag=vaultDrag;if(!drag||e.pointerId!==drag.pointerId)return;drag.lastX=e.clientX;drag.lastY=e.clientY;const distance=Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY);if(!drag.started){if(e.pointerType==='touch'&&distance>8){clearTimeout(drag.longPress);return}if(e.pointerType!=='touch'&&distance>=7)startVaultDrag(drag);return}e.preventDefault();moveVaultClone(drag,e.clientX,e.clientY);placeVaultMarker(drag,e.clientX,e.clientY)}
function startVaultDrag(drag){if(vaultDrag!==drag||drag.started||!vaultKey||mode!=='vault')return;clearTimeout(drag.longPress);drag.started=true;const rect=drag.card.getBoundingClientRect(),marker=document.createElement('div'),clone=drag.card.cloneNode(true);marker.className='vault-drop-marker';marker.style.minHeight=`${rect.height}px`;marker.style.height=`${rect.height}px`;marker.setAttribute('aria-hidden','true');clone.classList.add('vault-drag-clone');clone.setAttribute('aria-hidden','true');const password=clone.querySelector('[data-password]');if(password)password.textContent='••••••••••••';clone.querySelector('[data-act="password"]')?.classList.add('masked');clone.querySelector('[data-act="reveal"]')?.setAttribute('aria-pressed','false');clone.style.width=`${rect.width}px`;drag.offsetX=drag.startX-rect.left;drag.offsetY=drag.startY-rect.top;drag.marker=marker;drag.clone=clone;drag.card.replaceWith(marker);drag.card.classList.add('vault-dragging');document.body.append(clone);document.body.classList.add('vault-is-dragging');moveVaultClone(drag,drag.lastX,drag.lastY);placeVaultMarker(drag,drag.lastX,drag.lastY)}
function moveVaultClone(drag,x,y){drag.clone.style.transform=`translate3d(${x-drag.offsetX}px,${y-drag.offsetY}px,0)`}
function vaultCardPositions(grid){return new Map([...grid.querySelectorAll('.vault-card:not(.vault-dragging)')].map(card=>{const r=card.getBoundingClientRect();return[card.dataset.id,{left:r.left,top:r.top}]}))}
function animateVaultGridFrom(grid,first){for(const card of grid.querySelectorAll('.vault-card:not(.vault-dragging)')){const previous=first.get(card.dataset.id),rect=card.getBoundingClientRect();if(!previous)continue;const dx=previous.left-rect.left,dy=previous.top-rect.top;if(Math.abs(dx)<.5&&Math.abs(dy)<.5)continue;card.getAnimations().forEach(animation=>animation.cancel());card.animate([{transform:`translate3d(${dx}px,${dy}px,0)`},{transform:'translate3d(0,0,0)'}],{duration:210,easing:'cubic-bezier(.2,.8,.2,1)',fill:'both'})}}
function vaultDropIsValid(grid,x,y){const r=grid.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom}
function placeVaultMarker(drag,x,y){if(!vaultDropIsValid(drag.grid,x,y))return;const cards=[...drag.grid.querySelectorAll('.vault-card:not(.vault-dragging)')];let before=null;for(const card of cards){const r=card.getBoundingClientRect(),midY=r.top+r.height/2,midX=r.left+r.width/2;if(y<midY||(Math.abs(y-midY)<=r.height/2&&x<midX)){before=card;break}}if(before===drag.marker.nextSibling||(!before&&drag.marker===drag.grid.lastElementChild))return;const first=vaultCardPositions(drag.grid);if(before)drag.grid.insertBefore(drag.marker,before);else drag.grid.append(drag.marker);drag.moved=true;animateVaultGridFrom(drag.grid,first)}
function restoreVaultDrag(drag,{atMarker=false}={}){clearTimeout(drag.longPress);window.removeEventListener('pointermove',drag.onMove);window.removeEventListener('pointerup',drag.onUp);window.removeEventListener('pointercancel',drag.onCancel);document.body.classList.remove('vault-is-dragging');drag.clone?.remove();if(drag.marker?.isConnected){if(atMarker)drag.marker.replaceWith(drag.card);else{drag.marker.remove();if(drag.originNext?.isConnected)drag.grid.insertBefore(drag.card,drag.originNext);else drag.grid.append(drag.card)}}drag.card?.classList.remove('vault-dragging')}
function cancelVaultDrag(){const drag=vaultDrag;if(!drag)return;vaultDrag=null;restoreVaultDrag(drag)}
async function persistVaultOrder(ids){const client=ctx().client,previousItems=vaultItems,previousRows=vaultRows,payload=ids.map((id,sort_order)=>({id,sort_order}));vaultItems=ids.map(id=>previousItems.find(item=>item.id===id)).filter(Boolean);vaultRows=ids.map(id=>previousRows.find(row=>row.id===id)).filter(Boolean);try{const{error}=await client.rpc('reorder_vault_items',{p_items:payload});if(error)throw error;vaultRows=vaultRows.map((row,index)=>({...row,sort_order:index}))}catch{vaultItems=previousItems;vaultRows=previousRows;toast('Не удалось сохранить порядок');await loadVaultItems()}}
function endVaultDrag(e){const drag=vaultDrag;if(!drag||e.pointerId!==drag.pointerId)return;vaultDrag=null;const valid=drag.started&&vaultDropIsValid(drag.grid,e.clientX,e.clientY),changed=valid&&drag.moved;restoreVaultDrag(drag,{atMarker:changed});if(!changed)return;const ids=[...drag.grid.querySelectorAll('.vault-card')].map(card=>card.dataset.id);persistVaultOrder(ids)}
async function vaultAction(e){armLock();const b=e.target.closest('button'),card=e.target.closest('[data-id]');if(!b||!card)return;const x=vaultItems.find(v=>v.id===card.dataset.id);if(!x)return;if(b.dataset.act==='login'){if(!x.username)return toast('Логин не указан');await copySecret(x.username,'Логин скопирован')}if(b.dataset.act==='password'){if(!x.password)return toast('Пароль не указан');await copySecret(x.password,'Пароль скопирован')}if(b.dataset.act==='open'){try{const u=new URL(x.url);if(!['http:','https:'].includes(u.protocol))throw Error();window.open(u.href,'_blank','noopener')}catch{toast('Ссылка должна начинаться с http:// или https://')}}if(b.dataset.act==='edit')vaultItemDialog(x);if(b.dataset.act==='reveal'){const span=card.querySelector('[data-password]'),hide=()=>{span.textContent='••••••••••••';b.classList.remove('active');b.setAttribute('aria-pressed','false');b.setAttribute('aria-label','Показать пароль');b.title='Показать пароль';revealTimers.delete(x.id)};if(b.getAttribute('aria-pressed')==='true'){clearTimeout(revealTimers.get(x.id));hide()}else{if(!x.password)return toast('Пароль не указан');span.textContent=x.password;b.classList.add('active');b.setAttribute('aria-pressed','true');b.setAttribute('aria-label','Скрыть пароль');b.title='Скрыть пароль';clearTimeout(revealTimers.get(x.id));revealTimers.set(x.id,setTimeout(hide,12000))}}}
async function copySecret(value,msg){try{await navigator.clipboard.writeText(value);toast(msg,'success');setTimeout(async()=>{try{if(await navigator.clipboard.readText()===value)await navigator.clipboard.writeText('')}catch{}},45000)}catch{toast('Не удалось скопировать в буфер обмена')}}
function vaultItemDialog(item={}){dialog(`<h2>${item.id?'Изменить':'Новый'} доступ</h2><form class="module-form" id="moduleForm"><label>Сервис<input name="title" required value="${esc(item.title||'')}"></label><div class="module-form-row"><label>Логин<input name="username" value="${esc(item.username||'')}"></label><label>Пароль<input id="vaultSecret" type="password" autocomplete="new-password"></label></div><label>Ссылка<input name="url" type="url" value="${esc(item.url||'')}"></label><label>Комментарий<textarea name="notes">${esc(item.notes||'')}</textarea></label><div id="moduleError"></div><div class="module-dialog-actions">${item.id?'<button type="button" class="module-button" id="moduleDelete">Удалить</button>':''}<button type="button" class="module-button" data-close>Отмена</button><button class="module-button primary">Сохранить</button></div></form>`);$('#vaultSecret').value=item.password||'';$('#moduleForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),id=item.id||crypto.randomUUID(),now=new Date().toISOString(),plain={schema:1,title:f.get('title').trim(),username:f.get('username'),password:e.currentTarget.querySelector('#vaultSecret').value,url:f.get('url'),notes:f.get('notes'),favorite:item.favorite||false,createdAt:item.createdAt||now,updatedAt:now},envelope=await crypt(vaultKey,enc.encode(JSON.stringify(plain)),`focus:vault-item:v1:${uid()}:${id}`),orders=vaultRows.map(row=>Number(row.sort_order)).filter(Number.isFinite),row={id,user_id:uid(),version:1,envelope,sort_order:orders.length?Math.min(...orders)-1:0};const q=item.id?ctx().client.from('vault_items').update({envelope}).eq('id',id):ctx().client.from('vault_items').insert(row);const{error}=await q;if(error)return formError(error.message);closeDialog();loadVaultItems()};$('#moduleDelete')?.addEventListener('click',async()=>{await ctx().client.from('vault_items').update({deleted_at:new Date().toISOString()}).eq('id',item.id);closeDialog();loadVaultItems()})}
function createDialog(html,{id='moduleOverlay',overlayClass='',onClose}={}){const o=document.createElement('div');o.className=`module-overlay ${overlayClass}`.trim();o.id=id;o.innerHTML=`<section class="module-dialog"><button type="button" class="module-dialog-close" data-close aria-label="Закрыть" title="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>${html}</section>`;document.body.append(o);o.onclick=e=>{if(e.target.closest('[data-close]'))onClose?onClose():o.remove()};return o}
function dialog(html){if($('#moduleOverlay'))closeDialog();return createDialog(html,{onClose:closeDialog})}
function closeDialog(){clearPendingImages();$('#moduleOverlay')?.remove()}function formError(s){let n=$('#moduleError');if(n){n.className='module-error';n.textContent=s}}
function dbError(e){renderMessage('Модули ещё не подключены',`Примените миграции из папки supabase/migrations в Supabase. ${e.message||''}`)}
window.addEventListener('focus-auth-change',()=>{checkOwner();leaveShops();stopLibraryRealtime();const keepSession=vaultSessionMatchesUser();clearVaultMemory();if(!keepSession)clearVaultSession();closeDialog();if(mode)render()});window.addEventListener('pagehide',()=>{leaveShops();stopLibraryRealtime();clearVaultMemory()});window.addEventListener('pageshow',e=>{if(e.persisted&&mode==='vault'&&!vaultKey)render();if(e.persisted&&mode==='library')loadLibrary();if(e.persisted&&mode==='shops')render()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&mode==='library')queueLibraryRefresh()});window.addEventListener('focus',()=>{if(mode==='library')queueLibraryRefresh()});
['pointerdown','keydown'].forEach(type=>document.addEventListener(type,()=>{if(mode==='vault'&&vaultKey)armLock()},{passive:true}));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&vaultDrag)cancelVaultDrag()});
async function restore(){const saved=localStorage.getItem('focus_module_view');if(saved!=='library'&&saved!=='vault'&&saved!=='shops'&&saved!=='barcodes')return false;await setMode(saved,{persist:false});return true}
window.FocusModules={active:()=>!!mode,render,setMode,restore};
})();
