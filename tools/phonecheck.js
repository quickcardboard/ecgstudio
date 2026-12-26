// The touch layout's own controls, with real taps: the heart switch, View, Learn, the ••• switches (part a); Reset of a
// paced heart with an occlusion and AV block, and the crowded case with Shock (part b). Prints ok or FAIL per check.
//   node tools/phonecheck.js <device|WxH phone> <prefix> a|b [site]      (SHOTS=<folder> for the screenshots)
const {chromium,devices}=require('playwright');(async()=>{const [,,dev,pre,part,site]=process.argv,W=/^\d+x/.test(dev)&&dev.split('x').map(Number),S=(process.env.SHOTS||require('fs').mkdtempSync(require('os').tmpdir()+'/ecg-shots-'))+'/';
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}),c=await b.newContext({...devices[W?'iPhone 13':dev],...(W?{viewport:{width:W[0],height:W[1]}}:{}),deviceScaleFactor:1}),p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()==='error'&&console.log('CON',m.text()));
await c.addInitScript(()=>{localStorage.setItem('ecgstudio.tour','1');localStorage.setItem('ecgstudio.tips','close,rhythm,blocks,cut,view,ischemia,conditions,devices')});
await p.goto('file://'+require('path').join(__dirname,'..')+'/'+(site?'index.html':'app/index.html'));let f;for(let i=0;i<120&&!f;i++){await p.waitForTimeout(300);for(const x of p.frames())if(await x.evaluate(()=>!!window.ECGStudioApp).catch(()=>false))f=x}
const T=async s=>{await f.tap(s,{timeout:2500});await p.waitForTimeout(300)},shot=n=>p.screenshot({path:S+pre+n+'.png'}),ev=g=>f.evaluate(g);
const ok=(n,v)=>console.log(v?'ok  ':'FAIL',n,v===true?'':JSON.stringify(v));
await p.waitForTimeout(part==='a'?5500:3000);if(part==='a')await shot('1');
const boxes=()=>ev(()=>{const P=document.getElementById('pane3d').getBoundingClientRect(),r=[...document.querySelectorAll('.mheart,.mviewbtn,.mplayrow button,.mfloat button,.mscrub,.mcams')].filter(e=>e.offsetParent&&getComputedStyle(e).visibility!=='hidden').map(e=>[e.id||e.className,e.getBoundingClientRect()]);const bad=[];r.forEach(([n,a],i)=>{if(a.left<P.left||a.right>P.right||a.bottom>P.bottom)bad.push(n+' outside');r.slice(i+1).forEach(([m,q])=>{if(a.left<q.right-1&&q.left<a.right-1&&a.top<q.bottom-1&&q.top<a.bottom-1)bad.push(n+' x '+m)})});return bad});
ok('no overlaps',(await boxes()).length===0||await boxes());
if(part==='a'){await T('#mCut');ok('cut',await ev(()=>ECGStudioApp.tour.cut===100&&document.getElementById('mCut').getAttribute('aria-pressed')==='true'));await T('#mExt');ok('whole',await ev(()=>ECGStudioApp.tour.cut===0));
await T('#mView');ok('row open',await ev(()=>ECGStudioApp.tour.cams));await shot('2');ok('row fits',(await boxes()).length===0||await boxes());ok('4ch marked',await ev(()=>document.querySelector('#mCams [data-cam=front]').getAttribute('aria-pressed')));
await T('#mCams [data-cam=left]');ok('lateral',await ev(()=>document.querySelector('#mCams [data-cam=left]').getAttribute('aria-pressed')==='true'&&ECGStudioApp.tour.cams));
await T('#mCamsX');ok('row closed',await ev(()=>!ECGStudioApp.tour.cams));
await T('#mView');const h=await ev(()=>{const r=document.getElementById('pane3d').getBoundingClientRect();return{x:r.left+16,y:r.top+90}});const o=await(await f.frameElement().catch(()=>null))?.boundingBox()||{x:0,y:0};await p.touchscreen.tap(o.x+h.x,o.y+h.y);await p.waitForTimeout(700);ok('tap beside closes row',await ev(()=>!ECGStudioApp.tour.cams));
await T('#mView');await T('#mTabs [data-tab=rhythm]');ok('sheet over row',await ev(()=>!ECGStudioApp.tour.cams&&ECGStudioApp.tour.sheet==='rhythm'));await T('#sclose');ok('sheet shut',await ev(()=>ECGStudioApp.tour.sheet===''));
await T('#mTabs [data-tab=learn]');await shot('3');await T('#lExplain');await shot('4');ok('explain',await ev(()=>document.getElementById('learn').offsetHeight>50&&document.querySelector('.lhome').offsetHeight===0));await T('#lBack');ok('back to list',await ev(()=>document.querySelector('.lhome').offsetHeight>50));
await T('#lHelp');ok('help',await ev(()=>!document.getElementById('guide').hidden&&ECGStudioApp.tour.sheet===''));await shot('5');await T('#guideClose');ok('help shut',await ev(()=>document.getElementById('guide').hidden));
await T('#mMore');await T('.msw[data-for=ovLabels]');await shot('6');ok('labels on',await ev(()=>document.getElementById('ovLabels').checked&&document.querySelector('.msw').getAttribute('aria-checked')==='true'));await T('.msw[data-for=ovLabels]');await T('.msw[data-for=ovLegend]');await T('#mMore');await shot('7');await T('#mMore');await T('.msw[data-for=ovLegend]');await T('#mMore');
}else{// a complicated heart
await ev(()=>{const A=ECGStudioApp,T=A.tour;T.outside();T.addDevice('dual');T.occlude(T.arterySpot().node);T.block('AVN');T.closeAll()});await p.waitForTimeout(7000);const st=()=>ev(()=>({ins:ECGStudioApp.sim.insults.map(v=>v.node+v.kind)+'',b:JSON.stringify(ECGStudioApp.sim.blocks),dev:JSON.stringify(ECGStudioApp.deviceState),h:document.getElementById('ischTime').value,head:document.getElementById('mFind').textContent+' | '+document.getElementById('rhythm').textContent}));
await shot('8');const a=await st();console.log(a.head);await T('#mReset');await p.waitForTimeout(500);await shot('9');const z=await st();ok('reset',z.ins===''&&z.b==='{}'&&z.dev==='null');ok('no message',await ev(()=>document.getElementById('toast').hidden));
await ev(()=>{ECGStudioApp.tour.startVT()});await p.waitForTimeout(1500);await shot('A');ok('crowded',(await boxes()).length===0||await boxes());
await T('#mView');await p.waitForTimeout(300);ok('crowded row',(await boxes()).length===0||await boxes());await shot('B');await T('#mCamsX');
await T('#mReset');await p.waitForTimeout(500);ok('reset of VT',await ev(()=>!ECGStudioApp.tour.arrhythmia&&document.getElementById('toast').hidden));
}
await b.close()})()
