import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {previewCompass} from './compass.mjs';
import {readJson, writeStarter} from './merge-inputs.mjs';
const args=process.argv.slice(2);
const starter = args[1] === '--starter';
if (starter && args.length !== 6) {
  console.error('Expected --starter FILE BASE LEFT RIGHT');
  process.exit(2);
}
const starterPath = starter ? args.splice(1, 2)[1] : null;
if ((args.length!==4 && args.length!==6) || args[0]!=='--attest-common-base') {console.error('Usage: node compass-cli.mjs --attest-common-base BASE LEFT RIGHT [DECISIONS OUTPUT]');process.exit(2);}
try {
  const [base,left,right]=await Promise.all(args.slice(1,4).map(readJson));
  const decisions=args.length===6?await readJson(args[4]):{};
  const result=previewCompass(base,left,right,{attestCommonBase:true,decisions});
  console.log(JSON.stringify({...result,result:result.result?'Ready to write':null},null,2));
  if (starter) await writeStarter(starterPath, result.unresolved);
  if(args.length===6 && result.result){
    if(args.slice(1,5).some(p=>resolve(p)===resolve(args[5]))) throw new Error('Output must not replace an input');
    await writeFile(args[5],JSON.stringify(result.result,null,2)+'\n',{flag:'wx'});
  }
  if(result.unresolved.length||result.errors.length) process.exitCode=1;
}catch(e){console.error(e.message);process.exitCode=2;}
