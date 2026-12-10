import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {importLayout} from '../server/employee-import.js';

test('unlabelled masterlists automatically detect names and skip company labels',()=>{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('General');
  sheet.getCell('B4').value='Example Person One';sheet.getCell('B5').value='Example Person Two';
  for(const column of ['C','D','E','F'])sheet.getCell(column+'4').value='ONYX';
  const detected=importLayout(book);
  assert.equal(detected.needsMapping,undefined);assert.equal(detected.startRow,4);
  assert.equal(detected.nameColumn,2);assert.equal(detected.departmentColumn,0);assert.equal(detected.mapping,undefined);
  const chosen=importLayout(book,{nameColumn:2,departmentColumn:0,startRow:4});
  assert.equal(chosen.nameColumn,2);assert.equal(chosen.departmentColumn,0);assert.equal(chosen.startRow,4);
  assert.throws(()=>importLayout(book,{nameColumn:2,departmentColumn:2,startRow:4}),/separate department/);
  assert.throws(()=>importLayout(book,{nameColumn:2,startRow:0}),/valid first employee row/);
  assert.throws(()=>importLayout(book,{nameColumn:9,startRow:4}),/employee names/);
});

test('automatic masterlist detection skips leading titles and numeric row numbers',()=>{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('General');
  sheet.getCell('B2').value='GENERAL MASTERLIST';
  for(let row=4;row<=8;row++){sheet.getCell('A'+row).value=row-3;sheet.getCell('B'+row).value='Example Person '+String.fromCharCode(65+row);sheet.getCell('D'+row).value='ONYX';}
  const layout=importLayout(book);assert.equal(layout.nameColumn,2);assert.equal(layout.startRow,4);assert.equal(layout.mapping,undefined);
});

test('ambiguous text columns offer a choice instead of silently selecting one',()=>{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Contacts');
  sheet.addRows([['Example Person One','Other Person One'],['Example Person Two','Other Person Two']]);
  assert.equal(importLayout(book).needsMapping,true);
});

test('headers are recognized after blank and title rows, including rich text',()=>{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Employees');
  sheet.getCell('B2').value='General Masterlist';sheet.getCell('B5').value={richText:[{text:'Full '},{text:'Name'}]};sheet.getCell('D5').value='Dept.';
  sheet.getCell('B6').value='Example Person';sheet.getCell('D6').value='IT';
  const layout=importLayout(book);assert.equal(layout.nameColumn,2);assert.equal(layout.departmentColumn,4);assert.equal(layout.startRow,6);
});

test('one-column lists can start away from A1 and on another worksheet',()=>{
  const book=new ExcelJS.Workbook();book.addWorksheet('Empty');const sheet=book.addWorksheet('Names');
  sheet.getCell('C7').value='Example First';sheet.getCell('C8').value='Example Last';
  const layout=importLayout(book,{sheetId:sheet.id});assert.equal(layout.nameColumn,3);assert.equal(layout.startRow,7);
});
