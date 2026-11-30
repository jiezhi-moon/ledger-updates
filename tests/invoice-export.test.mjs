import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,existsSync} from 'node:fs';
const files=existsSync(new URL('../app.html',import.meta.url))?['pc']:['mobile'];
const html=Object.fromEntries(files.map(name=>[name,readFileSync(new URL(name==='pc'?'../app.html':'../mobile-invoice.html',import.meta.url),'utf8')]));
function fixture(name,store=new Map(),locks){
 const text=html[name],helper=text.slice(text.indexOf('// BEGIN INVOICE EXPORT NAMES'),text.indexOf('// END INVOICE EXPORT NAMES'));
 const window={localStorage:{getItem:key=>store.get(key)||null,setItem:(key,value)=>store.set(key,value)},navigator:{locks}};
 const context=vm.createContext({window,console});
 vm.runInContext(helper+'\nthis.names=invoiceExportNames;',context);
 return {names:context.names,window,context,store};
}
for(const name of files){
 test(name+': import basenames preserve Unicode and periods while replacing only input extensions',async()=>{
  const f=fixture(name);assert.equal(await f.names.next('XXX公司.pdf'),'XXX公司.xlsx');assert.equal(await f.names.next('另一公司.PNG'),'另一公司.xlsx');assert.equal(await f.names.next('A.B 公司.jpeg'),'A.B 公司.xlsx');assert.equal(await f.names.next('新公司.xlsx'),'新公司.xlsx');assert.equal(await f.names.next('ACME.Co'),'ACME.Co.xlsx');
 });
 test(name+': duplicate exports, numbered inputs and reopening continue increasing without overwrite',async()=>{
  const f=fixture(name);assert.equal(await f.names.next('公司.pdf'),'公司.xlsx');assert.equal(await f.names.next('公司.png'),'公司 (2).xlsx');assert.equal(await f.names.next('公司 (9).xlsx'),'公司 (9).xlsx');
  assert.equal(await fixture(name,f.store).names.next('公司.pdf'),'公司 (10).xlsx');assert.equal(await f.names.next('公司.pdf'),'公司 (11).xlsx');
 });
 test(name+': concurrent contexts reserve distinct sequential names under the browser lock',async()=>{
  let queue=Promise.resolve();const locks={request(_name,action){const result=queue.then(action);queue=result.catch(()=>{});return result;}};
  const store=new Map(),a=fixture(name,store,locks),b=fixture(name,store,locks);
  const names=await Promise.all(Array.from({length:20},(_,i)=>(i%2?a:b).names.next('公司.pdf')));assert.equal(new Set(names).size,20);assert.ok(names.includes('公司 (20).xlsx'));
 });
 test(name+': invalid storage and restricted browser storage still allow safe session export names',async()=>{
  const f=fixture(name,new Map([['invoice-export-filenames-v1','bad-json']]));Object.defineProperty(f.window,'localStorage',{get(){throw Error('blocked');}});
  assert.equal(await f.names.next('公司.pdf'),'公司.xlsx');assert.equal(await f.names.next('公司.pdf'),'公司 (2).xlsx');assert.ok((await f.names.next('a<>|?*.png')).endsWith('.xlsx'));assert.equal(f.names.stem('..\\公司.pdf'),'公司');
 });
 test(name+': G80 grade-chain names normalize for simplified/traditional, whitespace and full-width characters',()=>{
  const source=html[name],start=source.indexOf('    const NAME_NORMALIZATION_RULES'),end=source.indexOf('    function isSpreadsheet',start);
  const context=vm.createContext({normalizeLedgerImportName:v=>String(v??'').trim(),safeText:v=>String(v??'').trim(),norm:v=>String(v??'').replace(/\s+/g,'').trim()});
  vm.runInContext(source.slice(start,end)+'\nthis.normalize=normalizeItemName;',context);
  for(const value of ['G80级链条','g80 级 链条','Ｇ８０級鏈條','G80级起重链条','G80级链条 12mm'])assert.equal(context.normalize(value),'链条',value);
  assert.equal(context.normalize('G800级链条'),'G800级链条');assert.equal(context.normalize('链条吊具'),'链条吊具');
 });
 test(name+': all inline scripts compile and the export actually uses the reserved source-derived name',()=>{
  let count=0;for(const match of html[name].matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){if(/type\s*=\s*["'](?:application\/json|text\/plain)/i.test(match[1]))continue;new vm.Script(match[2],{filename:name+'-inline-'+(++count)});}assert.ok(count>0);
  assert.match(html[name],/await invoiceExportNames\.next\(currentFile\?\.name/);assert.ok(!html[name].includes('const OUTPUT_NAME'));
  assert.match(html[name],name==='mobile'?/await shareToolFile\([\s\S]{0,180},outputName\)/:/XLSX\.writeFile\(wb,outputName,/);
 });
}
test('mobile host persists only the invoice filename-counter key using the existing generic state API',{skip:!existsSync(new URL('../DownloadToolsView.swift',import.meta.url))},()=>{
 const swift=readFileSync(new URL('../DownloadToolsView.swift',import.meta.url),'utf8');assert.match(swift,/"mobile-invoice":"invoice-export-filenames-v1"/);assert.match(swift,/configuration\.websiteDataStore = \.nonPersistent\(\)/);
});
