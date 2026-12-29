(()=>{
'use strict';
let loading;
function engine(){
  if(window.ExcelJS)return Promise.resolve(window.ExcelJS);
  if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='./vendor/exceljs-4.4.0.min.js';
    script.onload=()=>resolve(window.ExcelJS);
    script.onerror=()=>{loading=null;reject(Error('Не удалось загрузить модуль Excel.'))};
    document.head.append(script);
  });
  return loading;
}
function ipKey(ip){
  if(ip.includes(':')&&/^[a-f0-9:.]+$/i.test(ip)){
    try{return new URL('http://['+ip+']/').hostname}catch{return ''}
  }
  const parts=ip.split('.');
  return parts.length===4&&parts.every(n=>/^(0|[1-9][0-9]{0,2})$/.test(n)&&Number(n)<=255)?ip:'';
}
function cellText(cell){
  const value=cell.value;
  if(value==null)return '';
  if(typeof value==='string')return value;
  if(typeof value==='number'){
    if(!Number.isSafeInteger(value)||Math.abs(value)>=1e15)throw Error('Запишите число как текст, чтобы сохранить все цифры');
    return /^0{2,}$/.test(cell.numFmt)?String(value).padStart(Math.min(cell.numFmt.length,2048),'0'):String(value);
  }
  if(value.richText)return value.richText.map(t=>t.text).join('');
  if(value.hyperlink&&typeof value.text==='string')return value.text;
  throw Error('Нужны значения без формул, дат и ошибок Excel');
}
async function inspect(file,shops,shopTitle){
  if(!/\.xlsx$/i.test(file.name)||file.size>5242880)throw Error('Выберите файл .xlsx размером до 5 МБ.');
  const Excel=await engine(),book=new Excel.Workbook();
  try{await book.xlsx.load(await file.arrayBuffer(),{ignoreNodes:['drawing','picture','dataValidations','conditionalFormatting']})}
  catch{throw Error('Не удалось прочитать .xlsx. Проверьте формат и защиту файла.')}
  const sheet=book.worksheets[0];
  if(!sheet)throw Error('В книге нет листов.');
  const known=new Map(),seen=new Set(),rows=[],errors=[];
  for(const s of shops){
    const key=ipKey(s.ip);
    known.set(key,known.has(key)?null:s);
  }
  let first=true;
  sheet.eachRow((row,line)=>{
    if(rows.length+errors.length>=2000)throw Error('Можно загрузить до 2 000 строк за раз.');
    try{
      const ip=cellText(row.getCell(1)).trim(),addr=cellText(row.getCell(2)).trim(),pw=cellText(row.getCell(3));
      if(!ip&&!addr&&!pw)return;
      if(first&&/^ip(?:[ -]?(?:адрес|address))?$/i.test(ip)){first=false;return}
      first=false;
      const key=ipKey(ip),item=known.get(key);
      if(!key)throw Error('Проверьте IP в колонке A');
      if(!shopTitle(addr)||addr.length>250)throw Error('Проверьте адрес в колонке B');
      if(item===null)throw Error('В Focus несколько магазинов с этим IP');
      if(!item&&!pw)throw Error('Для нового магазина нужен пароль в колонке C');
      if(pw.length>2048)throw Error('Слишком длинный пароль');
      if(seen.has(key))throw Error('Повтор IP в файле. Используется первая корректная строка');
      seen.add(key);
      rows.push({line,item,fields:{addr,ip_text:ip,pw:pw||null}});
    }catch(error){errors.push({line,message:error.message})}
  });
  return {sheet:sheet.name,rows,errors};
}
async function workbook(rows,includePasswords){
  const Excel=await engine(),book=new Excel.Workbook(),sheet=book.addWorksheet('Магазины',{views:[{state:'frozen',ySplit:1}]});
  const header=['IP','Магазин'];
  if(includePasswords)header.push('Пароль');
  sheet.columns=header.map((name,i)=>({header:name,width:[24,62,28][i],style:{numFmt:'@'}}));
  for(const row of rows){
    const values=[row.ip,row.address];
    if(includePasswords)values.push(row.password);
    if(values.some(v=>typeof v!=='string'))throw Error('Неполные данные');
    sheet.addRow(values);
  }
  const top=sheet.getRow(1);
  top.height=24;
  top.eachCell(c=>{
    c.font={bold:true,color:{argb:'FFFEE8D0'}};
    c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF323232'}};
    c.alignment={vertical:'middle',horizontal:'left'};
  });
  sheet.autoFilter={from:'A1',to:includePasswords?'C1':'B1'};
  return book.xlsx.writeBuffer();
}
window.ShopExcel={inspect,workbook,ipKey,engine};
})();
