self.window=self;
importScripts('./vendor/exceljs-4.4.0.min.js','./barcodes.js?v=3');
self.onmessage=async({data})=>{
  try{
    const book=new ExcelJS.Workbook();
    await book.xlsx.load(data);
    self.postMessage(FocusBarcodes.readRows(book.worksheets[0]));
  }catch(error){
    self.postMessage({failure:error instanceof RangeError && error.message.startsWith('До ')?error.message:'Не удалось прочитать первый лист .xlsx'});
  }
};
