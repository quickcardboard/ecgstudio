// node tools/research/adopt.js <heart.json> <folder of a separate checkout>: that checkout's engine with the heart adopted (for validation;
// adopting for good: write the settings into DEFAULTS by hand)
const fs=require('fs');const WT=process.argv[3];
const {expand}=require('./heartloss.js');
const x=JSON.parse(fs.readFileSync(process.argv[2]));const p=expand(x);
let e=fs.readFileSync(WT+'/src/engine.js','utf8');const n=e.length;
e=e.replace("  const api = { hypertrophyOptions,","  Object.assign(DEFAULTS, "+JSON.stringify(p)+");\n  const api = { hypertrophyOptions,");
e=e.replace("rvSourceGain: 0.7, rvCvMul: DEFAULTS.rvCvMul, apdRVoffset","rvSourceGain: 0.7 * DEFAULTS.rvSourceGain, rvCvMul: DEFAULTS.rvCvMul, apdRVoffset").replace("rvSourceGain: rvh ? 1.8 : 1, rvCvMul: (rvh","rvSourceGain: (rvh ? 1.8 : 1) * DEFAULTS.rvSourceGain, rvCvMul: (rvh");
if((e.match(/\* DEFAULTS\.rvSourceGain/g)||[]).length!==2)throw 'patch';
fs.writeFileSync(WT+'/src/engine.js',e);console.log('adopted',Object.keys(p).length,'settings');
