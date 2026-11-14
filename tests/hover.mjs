import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink, cp, mkdtemp } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const execute=promisify(execFile), here=dirname(fileURLToPath(import.meta.url)), build=resolve(here,'build');
const evidence={started:new Date().toISOString(),snapshots:[]};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cmd=async(...args)=>(await execute(resolve(here,'in-session'),args,{timeout:8000})).stdout.trim();
const dbus=(...args)=>cmd('qdbus6',...args);
let serial=0;
async function snapshot(label,code=''){
    const name=`stacks-hover-${process.pid}-${++serial}`,file=resolve(build,`${name}.js`);
    await writeFile(file,`${code};callDBus('org.kde.KWinWindowStacks.Demo','/Demo','org.kde.KWinWindowStacks.Demo','Snapshot',JSON.stringify({active:workspace.activeWindow?workspace.activeWindow.caption:null,windows:workspace.windowList().map(function(w){var r=w.frameGeometry;return {caption:w.caption,active:w.active,minimized:w.minimized,normalWindow:w.normalWindow,specialWindow:w.specialWindow,tooltip:w.tooltip,popupWindow:w.popupWindow,popupMenu:w.popupMenu,dialog:w.dialog,utility:w.utility,windowType:w.windowType,resourceClass:w.resourceClass,transientFor:w.transientFor?w.transientFor.caption:null,x:r.x,y:r.y,width:r.width,height:r.height};})}));`);
    try{
        const id=await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.loadScript',file,name);
        await dbus('org.kde.KWin',`/Scripting/Script${id}`,'org.kde.kwin.Script.run');await wait(100);
        const state=JSON.parse(await dbus('org.kde.KWinWindowStacks.Demo','/Demo','org.kde.KWinWindowStacks.Demo.LastSnapshot'));
        evidence.snapshots.push({label,...state});
        console.log(JSON.stringify({label,active:state.active,windows:state.windows.map(w=>({caption:w.caption,tooltip:w.tooltip,active:w.active,transientFor:w.transientFor}))}));
        return state;
    }finally{await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.unloadScript',name).catch(()=>{});await unlink(file).catch(()=>{});}
}
async function input(...args){await cmd(resolve(build,'input'),...args.map(String));}
const capture=name=>cmd('bash',resolve(here,'capture.sh'),resolve(build,`hover-${name}.png`));
try{
    if(process.argv.includes('--reload')){
        const fresh=await mkdtemp('/tmp/kwin-stacks-hover-');
        await cp(resolve(here,'../contents/ui'),resolve(fresh,'ui'),{recursive:true});
        evidence.source=fresh;
        await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.unloadScript','windowstacks');await wait(200);
        await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.loadDeclarativeScript',resolve(fresh,'ui/main.qml'),'windowstacks');
        await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.start');await wait(200);
        for(const name of ['Blue notes','Green editor','Amber custom header']){
            await snapshot(`activate ${name}`,`var w=workspace.windowList().find(w=>w.caption===${JSON.stringify(name)});if(w){w.minimized=false;workspace.activeWindow=w;}`);
            if(name==='Blue notes'&&process.argv.includes('--demo-layout')){
                await snapshot('restore demo layout','workspace.activeWindow.setMaximize(false,false);workspace.activeWindow.frameGeometry={x:120,y:120,width:760,height:500};');
                await wait(200);
            }
            await input('chord',125,31);await wait(150);
        }
    }
    let state=await snapshot('initial');
    let active=state.windows.find(w=>w.active&&w.normalWindow);
    if(!active)active=state.windows.find(w=>w.caption==='Amber custom header');
    if(!active)throw new Error('No demo content window to use');
    await input('move',Math.round(active.x+120),Math.round(active.y+120));
    if(!process.argv.includes('--passive'))await input('click');
    await wait(200);
    state=await snapshot('app content clicked');await capture('before');
    let bar=state.windows.find(w=>w.caption==='Window Stacks — tab strip');
    const barRect=bar||{x:active.x,y:active.y-38,width:active.width,height:38};
    await input('move',Math.round(barRect.x+100),Math.round(barRect.y+19));
    if(process.argv.includes('--tab-click')){await input('click');await wait(150);await snapshot('first tab clicked');}
    await wait(1150);await snapshot('tab hovered 1150ms');await capture('tab-1150');
    await wait(2400);await snapshot('tab hovered 3550ms');await capture('tab-3550');
    await input('move',Math.round(active.x+120),Math.round(active.y+120));await input('click');await wait(250);
    await snapshot('app clicked after tab hover');
    await input('move',Math.round(barRect.x+barRect.width-72),Math.round(barRect.y+19));
    await wait(1150);await snapshot('add button hovered 1150ms');await capture('button-1150');
    await wait(2400);await snapshot('add button hovered 3550ms');await capture('button-3550');
    await input('move',Math.round(active.x+120),Math.round(active.y+120));await input('click');await wait(200);
    await snapshot('final app focus');
    if(process.argv.includes('--assert-persistent')){
        for(let i=0;i<3;++i){await input('click');await wait(200);await snapshot(`repeated content click ${i+1}`);}
        const start=evidence.snapshots.findIndex(s=>s.label==='initial');
        evidence.passed=evidence.snapshots.slice(start).every(s=>{
            const strip=s.windows.find(w=>w.caption==='Window Stacks — tab strip');
            const app=s.windows.find(w=>w.active&&w.normalWindow&&w.caption!=='Window Stacks — tab strip');
            return strip&&!strip.popupWindow&&app&&Math.abs(strip.x-app.x)<=1&&Math.abs(strip.y-(app.y-38))<=1&&Math.abs(strip.width-app.width)<=2;
        });
        console.log(`${evidence.passed?'PASS':'FAIL'} strip stays attached and is not a dismissible popup through clicks and delayed hover`);
        if(!evidence.passed)process.exitCode=1;
        await capture('persistent-final');
    }
    if(process.argv.includes('--idle20')){
        console.log('Waiting 20 seconds without injecting input');
        await wait(20000);
        const state=await snapshot('idle 20 seconds');
        const strip=state.windows.find(w=>w.caption==='Window Stacks — tab strip');
        const app=state.windows.find(w=>w.active&&w.normalWindow&&w.caption!=='Window Stacks — tab strip');
        const present=strip&&!strip.popupWindow&&app&&Math.abs(strip.x-app.x)<=1&&Math.abs(strip.y-(app.y-38))<=1;
        evidence.idle20Passed=present;
        console.log(`${present?'PASS':'FAIL'} non-popup strip remains after 20 seconds without input`);
        if(!present)process.exitCode=1;
        await capture('idle20');
    }
}catch(error){evidence.error=String(error.stack||error);console.error(evidence.error);process.exitCode=1;}
finally{evidence.finished=new Date().toISOString();await writeFile(resolve(build,'hover-evidence.json'),JSON.stringify(evidence,null,2)+'\n');}
