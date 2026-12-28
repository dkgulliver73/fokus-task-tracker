const test=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('../vendor/exceljs-4.4.0.min.js');
const {ShopExcel}=new Function('window',require('node:fs').readFileSync(require('node:path').join(__dirname,'../shop-excel.js'),'utf8')+';return window')({ExcelJS});
const inspect=(bytes,existing=[])=>ShopExcel.inspect({name:'test.xlsx',size:bytes.length,arrayBuffer:async()=>bytes},existing,x=>x);
const row={address:'МГ64 ВЛС Тестовая, 12',ip:'192.0.2.1',password:'001234'};
test('text password, original address and formula-like text survive round trip',async()=>{
 const bytes=await ShopExcel.workbook([row,{...row,ip:'192.0.2.2',password:'=1+2'}],true);
 const {rows,errors}=await inspect(bytes);
 assert.equal(errors.length,0);
 assert.equal(rows[0].fields.addr,row.address);
 assert.equal(rows[0].fields.pw,row.password);
 assert.equal(rows[1].fields.pw,'=1+2');
});
test('default export omits credentials and preserves existing passwords on update',async()=>{
 const bytes=await ShopExcel.workbook([row],false);
 const wb=await new ExcelJS.Workbook().xlsx.load(bytes);
 assert.equal(wb.worksheets[0].columnCount,2);
 const {rows}=await inspect(bytes,[row]);
 assert.equal(rows[0].fields.pw,null);
 assert.equal(rows[0].item,row);
 assert.equal((await inspect(bytes)).errors.length,1);
});
test('headerless sheet, numeric passwords, invalid and duplicate lines',async()=>{
 const wb=new ExcelJS.Workbook(),s=wb.addWorksheet('Пример');
 s.addRow([row.ip,row.address,123456]);
 s.addRow([row.ip,row.address,123456]);
 s.addRow(['192.0.2.300',row.address,123]);
 s.addRow(['192.0.2.3',row.address,{formula:'1+1',result:2}]);
 s.addRow(['192.0.2.4',row.address,123]).getCell(3).numFmt='000000';
 const result=await inspect(await wb.xlsx.writeBuffer());
 assert.equal(result.rows[0].fields.pw,'123456');
 assert.equal(result.rows[1].fields.pw,'000123');
 assert.equal(result.errors.map(e=>e.line).join(','),'2,3,4');
});
