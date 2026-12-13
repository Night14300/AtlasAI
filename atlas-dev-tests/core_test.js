// Piston-facet core: the page draws with no errors, the core reacts to speaking, and screenshots of key states.
const {chromium}=require("playwright");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1200,height:900}});
 const errs=[];pg.on("pageerror",e=>errs.push(e.message));pg.on("console",m=>{if(m.type()==="error")errs.push(m.text())});
 await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+" | "+x)};
 const set=(id)=>pg.evaluate((i)=>{window.AtlasHolo.stopAuto();window.AtlasHolo.setState(i);},id);
 const lvl=()=>pg.evaluate(()=>window.__voiceLevel());
 const shot=async(n)=>{const c=await pg.$("#core");await c.screenshot({path:"core_"+n+".png"});};
 ok("voice level reader exists",typeof await lvl()==="number",String(await lvl()));
 await set("neutral");await sleep(2500);const quiet=await lvl();ok("quiet when neutral",quiet<.05,quiet.toFixed(3));await shot("neutral");
 await set("speaking");let peak=0;for(let i=0;i<20;i++){await sleep(100);peak=Math.max(peak,await lvl());}
 ok("speaking moves the core (simulated rhythm with the voice off)",peak>.3,"peak "+peak.toFixed(3));await shot("speaking");
 for(const s of ["thinking","sad","angry","offline"]){await set(s);await sleep(2500);await shot(s);}
 await pg.evaluate(()=>window.AtlasHolo.setLimp(true));await set("neutral");await sleep(2500);await shot("limp");
 await pg.evaluate(()=>window.AtlasHolo.setLimp(false));await set("happy");await sleep(1500);
 const box=await (await pg.$("#core")).boundingBox();await pg.mouse.click(box.x+box.width/2,box.y+box.height/2);await sleep(250);await shot("happy_tap");
 ok("voice reports nothing to measure when no clip plays",await pg.evaluate(()=>window.AtlasVoice.level())===null,"");
 ok("talk reports 0 when the microphone is off",await pg.evaluate(()=>window.AtlasTalk.level())===0,"");
 const fps=await pg.evaluate(()=>new Promise(r=>{let n=0,t0=performance.now();(function f(){n++;if(performance.now()-t0<2000)requestAnimationFrame(f);else r(n/2);})();}));
 ok("still animating smoothly",fps>25,fps.toFixed(0)+" fps (headless)");
 ok("no page errors",errs.length===0,errs.join(" / "));
 await b.close();console.log(bad?"FAILED "+bad:"ALL PASS");process.exit(bad?1:0);
})();
