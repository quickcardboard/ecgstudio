// Plays the simulator's or Training's tutorial with real taps (a mouse on WxH), prints every card, and saves screenshots.
//   node tools/tourplay.js <device|WxH> <prefix> quick|full|tips:<a,b>|training [site]
// Devices are Playwright's names ("iPhone 13", "iPad Mini"); the app shell unless `site`; WxH is the desktop website.
// tips: rhythm, blocks, cut, view, speed, ischemia, conditions, devices. Screenshots: SHOTS=<folder>, or a new temporary one.
// Look for "over ring", "TIMEOUT", "ERR"; a tour must print "ended". Up to four at a time.
const {chromium,devices}=require('playwright');(async()=>{const [,,dev,pre,what,site]=process.argv,W=/^\d+x/.test(dev)&&dev.split('x').map(Number),S=(process.env.SHOTS||require('fs').mkdtempSync(require('os').tmpdir()+'/ecg-shots-'))+'/',TRN=/^training/.test(what);
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}),c=await b.newContext(W?{viewport:{width:W[0],height:W[1]}}:{...devices[dev],deviceScaleFactor:1}),p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
if(what!=='quick')await c.addInitScript(()=>{try{localStorage.setItem('ecgstudio.tour','1');if(!localStorage.getItem('ecgstudio.tips'))localStorage.setItem('ecgstudio.tips','x')}catch(e){}});
await p.goto('file://'+require('path').join(__dirname,'..')+'/'+(W||site?'index.html':'app/index.html'));if(TRN){await p.waitForTimeout(1500);await p.evaluate(()=>[...document.querySelectorAll('#tabs button')].pop().click())}
let f;for(let i=0;i<120&&!f;i++){await p.waitForTimeout(300);for(const x of p.frames())if(await x.evaluate(([w,t])=>w==='quick'||t?!!(window.ECGTour&&ECGTour.running):!!window.ECGStudioApp,[what,TRN]).catch(()=>false))f=x}
const cdp=W?null:await c.newCDPSession(p),off=async()=>W||site?{x:0,y:0}:await(await f.frameElement()).boundingBox();
const tap=async(x,y,n=1)=>{const o=await off();for(let i=0;i<n;i++){W?await p.mouse.click(o.x+x,o.y+y):await p.touchscreen.tap(o.x+x,o.y+y);await p.waitForTimeout(70)}};
const drag=async(x,y,dx,dy)=>{const o=await off();x+=o.x;y+=o.y;if(W){await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up();return}const T=(t,a)=>cdp.send('Input.dispatchTouchEvent',{type:t,touchPoints:a});await T('touchStart',[{x,y}]);for(let i=1;i<=8;i++){await T('touchMove',[{x:x+dx*i/8,y:y+dy*i/8}]);await p.waitForTimeout(16)}await T('touchEnd',[])};
const card=()=>f.evaluate(()=>{const q=s=>document.querySelector('#tour '+s);if(!window.ECGTour.running||!q('.t-card'))return null;const r=q('.t-ring'),b=r.hidden?null:r.getBoundingClientRect(),k=q('.t-card').getBoundingClientRect();return{n:q('.t-n').textContent,x:q('p').textContent,bottom:Math.round(100*k.bottom/innerHeight),ring:b&&{x:b.x+b.width/2,y:b.y+b.height/2},over:b&&!(k.bottom<b.top+2||k.top>b.bottom-2||k.right<b.left||k.left>b.right),btns:[...document.querySelectorAll('#tour button')].filter(e=>e.offsetParent).map(e=>e.textContent)}});
const state=()=>f.evaluate(()=>{const A=window.ECGStudioApp;if(!A)return{mode:ECGTraining.st.mode,hist:ECGTraining.st.hist.length,rating:document.getElementById('hRating').textContent};return{cut:A.tour.cut,blocks:Object.keys(A.sim.blocks)+'',ins:A.sim.insults.map(v=>v.branch)+'',arr:A.tour.arrhythmia,dev:(A.tour.device||{}).type,sheet:A.tour.sheet}});
const btn=t=>f.evaluate(t=>[...document.querySelectorAll('#tour button')].find(e=>e.offsetParent&&e.textContent===t).click(),t);
let k=0,wrong=false;async function play(tag,ms=100000){let last='',tl=0;const t0=Date.now();while(Date.now()-t0<ms){const v=await card();if(!v){console.log(tag,'ended',JSON.stringify(await state()));return}
if(v.x===last&&Date.now()-tl<7000){await p.waitForTimeout(150);continue}
await p.waitForTimeout(600);const w=await card();if(!w||w.x!==v.x){last='';continue}tl=Date.now();last=v.x;k++;await p.screenshot({path:`${S}${pre}${String(k).padStart(2,'0')}.png`});console.log(`${k} ${tag}[${w.n}] ${w.x} {${w.btns}}${w.over?' **over ring**':''} ${w.bottom}%`);
const R=w.ring,x=w.x;
if(/type S, I/.test(x))await p.keyboard.type('si');else if(/type S, T/.test(x))await p.keyboard.type('st');
else if(/Your turn\. Cause/.test(x)&&!wrong){wrong=true;const s=await f.evaluate(()=>{const s=ECGStudioApp.tour.arterySpot();return{x:s.x,y:s.y}});await tap(s.x,s.y,2)}
else if(w.btns.includes('Hint'))await btn('Hint');
else{const g=w.btns.find(q=>/^(Start|Take the tour|Next|Done|Got it|Block the AV)/.test(q));if(g){if(TRN)await f.locator('#tour button',{hasText:g}).last().tap();else await btn(g)}
else if(/rag the heart/.test(x))await drag(R.x,R.y,110,60);
else if(/[Ss]wipe/.test(x)&&R)await drag(R.x+70,R.y,-140,0);else if(/rag (the speed|it back)/.test(x)){const o=await off(),d=/back/.test(x);await p.locator('#timescale').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'))},d?5:2)}
else if(/the speed until|Keep tapping/.test(x))await tap(R.x,R.y,3+(/until/.test(x)&&await f.evaluate(()=>ECGStudioApp.tour.speed===1)?0:0));
else if(/three times/.test(x)&&R)await tap(R.x,R.y,3);
else if(/ouble tap|ouble-click|twice/.test(x)&&R)await tap(R.x,R.y,2);
else if(/hold/.test(x)&&!W){const o=await off();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:o.x+R.x,y:o.y+R.y}]});await p.waitForTimeout(900);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
else if(R)await tap(R.x,R.y);else console.log('   (no ring)')}}console.log(tag,'TIMEOUT')}
if(!/^tips/.test(what)){if(/full/.test(what)){await p.waitForTimeout(1500);if(TRN){await btn('Skip');await p.waitForTimeout(500);await f.evaluate(()=>document.getElementById('helpTour').click())}else await f.evaluate(()=>{const g=document.getElementById('guide');g.hidden=false;const b=[...document.querySelectorAll('#guide button, button')].find(e=>e.textContent.trim()==='Full tutorial');b.click()});await p.waitForTimeout(900)}await play(what)}else{await p.waitForTimeout(1500);for(const t of what.slice(5).split(',')){await f.evaluate(()=>{ECGStudioApp.tour.closeAll();ECGStudioApp.tour.reset()});await p.waitForTimeout(500);const q=W?`#tabs [data-tab="${t}"]`:({devices:'#mDev',speed:'#mSpeed',cut:'#mCut',view:'#mView'})[t]||`#mTabs [data-tab="${t}"]`;await f.click(q);await p.waitForTimeout(900);await play(t,30000);
await f.evaluate(()=>ECGStudioApp.tour.closeAll());await p.waitForTimeout(400);await f.click(q);await p.waitForTimeout(900);if(await card())console.log(t,'SHOWN AGAIN');}}
await p.waitForTimeout(800);console.log(JSON.stringify(await state()));await b.close()})()
