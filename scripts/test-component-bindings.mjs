import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const babel = require('next/dist/compiled/babel/bundle');
const parser = babel.parser();
const traverse = babel.traverse().default;
async function files(directory) {
 const result=[];
 for(const entry of await readdir(directory,{withFileTypes:true})) {
  const path=`${directory}/${entry.name}`;
  if(entry.isDirectory()) result.push(...await files(path));
  else if(/\.jsx$/.test(path)) result.push(path);
 }
 return result;
}
test('every JSX component has a defined binding, including conditional dialogs', async () => {
 const missing=[];
 for(const file of [...await files('app'),...await files('components')]) {
  const ast=parser.parse(await readFile(file,'utf8'),{sourceType:'module',plugins:['jsx']});
  traverse(ast,{JSXOpeningElement(path){
   let name=path.node.name;
   while(name.type==='JSXMemberExpression') name=name.object;
   if(name.type==='JSXIdentifier' && /^[A-Z]/.test(name.name) && !path.scope.hasBinding(name.name)) missing.push(`${file}:${name.loc.start.line} ${name.name}`);
  }});
 }
 assert.deepEqual(missing,[],`Undefined JSX components: ${missing.join(', ')}`);
});
