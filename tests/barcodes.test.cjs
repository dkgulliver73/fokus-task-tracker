const test=require('node:test');
const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require.resolve('../barcodes.js'),'utf8');
const {validate,encode,label,layout,readRows,findProducts}=new Function('window',src+';return window.FocusBarcodes')({});
test('EAN-13 checksum and leading zero',()=>{
  assert.equal(validate('400638133393').code,'4006381333931');
  assert.equal(validate('0 123456 789012').code,'0123456789012');
  for(const input of ['4006381333932','-400638133393','123','400638133393x'])assert.ok(validate(input).error);
});
test('EAN-13 symbol and safe SVG text',()=>{
  const code='4006381333931';
  assert.equal(encode(code),'10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
  const svg=label({code,name:'<товар&>'},37.29,true).svg;
  assert.ok(svg.includes('&lt;товар&amp;&gt;'));
  assert.ok(svg.includes('30.69mm'));
});
test('Excel header, duplicate and invalid check digit',()=>{
  const values=['EAN-13','400638133393','4006381333931','4006381333939'];
  const {rows,errors}=readRows({eachRow:fn=>values.forEach((v,i)=>fn({getCell:n=>({text:n===1?v:n===2?'Товар':'',value:n===1?v:null})},i+1))});
  assert.equal(rows.length,1);
  assert.match(errors[0],/Строка 3 · Повтор/);
  assert.match(errors[1],/Строка 4 · Неверная/);
});
test('A4 pagination and copy counts',()=>{
  const l=label({code:'4006381333931',name:'Товар'},37.29,true);
  const pages=layout([l,l],50);
  assert.ok(pages.length>1);
  assert.equal(pages.flat().length,100);
  for(const {x,y} of pages.flat())assert.ok(x>=0&&y>=0&&x+l.width<=210&&y+l.height<=297);
});
test('Existing product numbers require explicit confirmation before checksum correction',()=>{
  const result=validate('4600831000386');
  assert.equal(result.code,undefined);
  assert.equal(result.suggestion,'4600831000383');
  assert.equal(validate(result.suggestion).code,result.suggestion);
  assert.equal(validate('4 607002 653393').code,'4607002653393');
  assert.equal(validate('46070026533').suggestion,undefined);
});
const Excel=require('../vendor/exceljs-4.4.0.min.js');
test('Product register groups nonadjacent lines and selects only existing valid EANs',()=>{
 const sheet=new Excel.Workbook().addWorksheet('Лист1');
 sheet.addRows([['Код товара','Наименование','Штрих-код'],[2,'Разруб мяса',2],[20699,'Лимонад','4600831000386'],[4,'Вафли',4607015230444],[20699,'Лимонад',4600831000383],[4,'Вафли',4607015230444],[4,'Вафли','0123456789012'],[5,'Нет цифры',460083100038],[6,'Ошибка',4600831000386]]);
 const {rows,errors,catalog}=readRows(sheet);
 assert.ok(catalog);
 assert.deepEqual(rows.map(r=>[r.id,r.code]),[['20699','4600831000383'],['4','4607015230444']]);
 assert.deepEqual(rows[1].options,['4607015230444','0123456789012']);
 assert.equal(errors.length,3);
});
test('Catalog searches alternate codes and prioritizes exact product IDs over partial matches',()=>{
 const rows=Array.from({length:60},(_,i)=>({id:'55'+i,name:'Товар',options:['4006381333931']}));
 const item={id:'55',name:'Вода газированная Лимонад',options:['4607015230444','0123456789012']};
 rows.push(item);
 assert.equal(findProducts(rows,'55')[0],item);
 assert.deepEqual(findProducts(rows,'0123456789012'),[item]);
 assert.deepEqual(findProducts(rows,'лимонад ВОДА'),[item]);
 assert.equal(findProducts(rows,'').length,30);
});
test('LK paste preserves order, leading zeroes and original Excel line numbers',()=>{
  const {resolveInput}=new Function('window',src+';return window.FocusBarcodes')({});
  const items=new Map([['04',{id:'04',name:'Вафли',code:'4607015230444'}],['20699',{id:'20699',name:'Лимонад',code:'4600831000383'}]]);
  items.set('7',{...items.get('04'),id:'7'});
  const {rows:found,errors:missing,duplicates}=resolveInput('Код товара\tНазвание\r\n20699\tА\r\n\r\n04\tБ\r\n4\r\n 20699 \r\n7\r\n20699\r\n',{ids:items,codes:new Map(),names:new Map()});
  assert.deepEqual(found.map(r=>r.id),['20699','04']);
  assert.equal(duplicates,3);
  assert.equal(layout(found.map(r=>label(r,37.29,true)),2).flat().length,4);
  assert.match(missing[0],/^Строка 5 · 4/);
  found[0].code='other';
  assert.equal(items.get('20699').code,'4600831000383');
});
test('Unified input resolves IDs, names, secondary codes and manual EAN in one queue',()=>{
 const {resolveInput,catalogIndex}=new Function('window',src+';return window.FocusBarcodes')({});
 const idx=catalogIndex([{id:'20699',name:'Лимонад',code:'4600831000383',options:['4600831000383','0123456789012']}]);
 const result=resolveInput('20699\nЛИМОНАД\n0123456789012\n400638133393\nнет',idx);
 assert.deepEqual(result.rows.map(r=>r.code),['4600831000383','0123456789012','4006381333931']);
 assert.equal(result.duplicates,1);
 assert.equal(result.errors.length,1);
 assert.equal(result.rows[1].name,'Лимонад');
 assert.equal(resolveInput('4600831000386',idx).correct,'4600831000383');
 assert.equal(resolveInput('лимон',idx).rows.length,0);
});
test('Rubik wraps Cyrillic product names without stretching the letters or moving bars horizontally',()=>{
  const context={};
  new Function('window',require('node:fs').readFileSync(require.resolve('../vendor/rubik-label.js'),'utf8'))(context);
  const api=new Function('window',src+';return window.FocusBarcodes')(context);
  const sample=api.label({name:'Черева свиная ДЛЯ КОЛБАС Калибр 34-36мм Категория А 5м пучок',code:'4640379403192'},37.29,true);
  assert.equal((sample.svg.match(/translate\(56\.5 /g)||[]).length,2);
  assert.doesNotMatch(sample.svg,/textLength|spacingAndGlyphs/);
  assert.match(sample.svg,/M11 19h1v75/);
  assert.equal(api.label({name:'Молоко',code:'4640379403192'},37.29,true).height,30.69);
});
