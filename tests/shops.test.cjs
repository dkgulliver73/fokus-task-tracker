const test=require('node:test');
const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../focus-modules.js'),'utf8');
const {shopCode,shopTitle}=new Function(src.slice(src.indexOf('function parseShopAddress('),src.indexOf('function leaveShops('))+';return {shopCode,shopTitle}')();
test('route by city code and keep the street in card headings',()=>{
  for(const [input,code,title] of [
    ['МГ64 БЛК Тестовая, 12','64','Тестовая, 12'],
    ['МГ64 ВЛС Тестовая, 12','64','Тестовая, 12'],
    [' влс — Мира, 2','64','Мира, 2'],
    ['ВЛСная, 4','','ВЛСная, 4'],
    ['мг73 улн Ленина, 10','73','Ленина, 10'],
    ['МГ 73 — УЛН, Мира, 2','73','Мира, 2'],
    ['МГ64 БЛК','',''],
    ['МГ73 УЛН','',''],
    ['МГ73 ЧРД Советский, 6А','73','Советский, 6А'],
    ['МГ64 20 лет, 1','64','20 лет, 1'],
    ['МГ730 Мира, 5','','МГ730 Мира, 5'],
    ['Советская, 7','','Советская, 7']
  ]){
    if(title)assert.equal(shopCode(input),code);
    assert.equal(shopTitle(input),title);
  }
});

test('city abbreviations with and without a regional prefix',()=>{
  for(const city of ['БКЛ','ДМТ','ИШВ','НУЛ','УЛН','ЧРД']){
    for(const prefix of ['', 'МГ73 ', 'МГ 73 — ']){
      const address=prefix+city.toLowerCase()+' Ленина, 10';
      assert.equal(shopCode(address),'73');
      assert.equal(shopTitle(address),'Ленина, 10');
    }
  }
  assert.equal(shopCode('БЛК Мира, 2'),'64');
  assert.equal(shopCode('МГ64 БКЛ Мира, 2'),'73');
  assert.equal(shopTitle('Нулевая, 1'),'Нулевая, 1');
});
