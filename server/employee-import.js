export const cellText = cell => cell.value?.richText
  ? cell.value.richText.map(part => part.text).join('')
  : cell.value?.formula ? String(cell.value.result ?? '') : cell.text;

const nameHeaders = new Set(['fullname','fullnames','employeename','employeenames','name','names','employee','employees','employeefullname']);
const normalizeHeader = value => value.toLowerCase().replace(/[^a-z0-9]/g,'');
const sheetLabels = new Set(['general masterlist','general master list','masterlist','master list','employee list','list of employees','employee masterlist']);
const valueKey = value => value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const looksLikeName = value => value.length<=120 && !sheetLabels.has(valueKey(value)) && /\p{L}/u.test(value) && /^[\p{L}\p{M}\s.'’,()\-]+$/u.test(value);
const invalid = message => { throw Object.assign(new Error(message), {status:400}); };
function columnLetter(index) {
  let result='';
  while(index>0) { index--;result=String.fromCharCode(65+index%26)+result;index=Math.floor(index/26); }
  return result;
}

// Recognize a single varying names column among blanks, numbers and repeated
// company labels. Ambiguous text columns still require an explicit choice.
export function importLayout(workbook, options={}) {
  const sheet = options.sheetId == null ? workbook.worksheets[0] : workbook.getWorksheet(Number(options.sheetId));
  if(!sheet) invalid('Choose a worksheet from this file.');
  if(sheet.rowCount>10050) invalid('Import up to 10,000 employees at a time.');
  let firstDataRow=0;
  const populatedColumns=new Map();
  sheet.eachRow((row,rowNumber)=>{
    row.eachCell((cell,column)=>{
      const value=cellText(cell).trim();
      if(!value)return;
      if(!firstDataRow)firstDataRow=rowNumber;
      if(!populatedColumns.has(column))populatedColumns.set(column,value);
    });
  });
  if(!firstDataRow) invalid('The worksheet contains no employees.');
  const columns=[...populatedColumns].sort((a,b)=>a[0]-b[0]).map(([index,sample])=>({index,label:columnLetter(index),sample:sample.slice(0,80)}));
  const layout={sheetId:sheet.id,sheets:workbook.worksheets.map(s=>({id:s.id,name:s.name})),columns,startRow:firstDataRow,nameColumn:'',departmentColumn:0};
  if(options.nameColumn != null) {
    const nameColumn=Number(options.nameColumn),departmentColumn=Number(options.departmentColumn ?? 0),startRow=Number(options.startRow);
    if(!Number.isSafeInteger(nameColumn)||!populatedColumns.has(nameColumn))invalid('Choose the column containing employee names.');
    if(!Number.isSafeInteger(departmentColumn)||(departmentColumn!==0&&!populatedColumns.has(departmentColumn))||departmentColumn===nameColumn)invalid('Choose a separate department column or leave everyone Unassigned.');
    if(!Number.isSafeInteger(startRow)||startRow<1||startRow>sheet.rowCount)invalid('Choose a valid first employee row.');
    return {sheet,nameColumn,departmentColumn,startRow,mapping:{...layout,nameColumn,departmentColumn,startRow}};
  }
  for(let rowNumber=firstDataRow;rowNumber<=Math.min(sheet.rowCount,firstDataRow+49);rowNumber++) {
    const row=sheet.getRow(rowNumber);let nameColumn=0,departmentColumn=0;
    row.eachCell((cell,column)=>{
      const header=normalizeHeader(cellText(cell));
      if(nameHeaders.has(header))nameColumn=column;
      if(['department','dept'].includes(header))departmentColumn=column;
    });
    if(nameColumn)return {sheet,nameColumn,departmentColumn,startRow:rowNumber+1};
  }
  if(columns.length===1)return {sheet,nameColumn:columns[0].index,departmentColumn:0,startRow:firstDataRow};
  const candidates=columns.filter(column=>{
    const values=[];
    sheet.eachRow(row=>{const value=cellText(row.getCell(column.index)).trim();if(value&&!sheetLabels.has(valueKey(value)))values.push(value);});
    const names=values.filter(looksLikeName),distinct=new Set(names.map(valueKey));
    return names.length>=2 && names.length/values.length>=0.8 && distinct.size>=2 && distinct.size/names.length>=0.7;
  });
  if(candidates.length===1) {
    const nameColumn=candidates[0].index;let startRow;
    sheet.eachRow((row,rowNumber)=>{if(startRow==null&&looksLikeName(cellText(row.getCell(nameColumn)).trim()))startRow=rowNumber;});
    return {sheet,nameColumn,departmentColumn:0,startRow};
  }
  return {sheet,needsMapping:true,mapping:layout};
}
