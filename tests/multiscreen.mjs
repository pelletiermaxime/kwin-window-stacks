import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink, cp, mkdtemp } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execute = promisify(execFile), here = dirname(fileURLToPath(import.meta.url)), build = resolve(here, 'build');
const evidence = { started: new Date().toISOString(), assertions: [], snapshots: [] };
const pause = ms => new Promise(r => setTimeout(r, ms));
const command = async (...args) => (await execute(resolve(here, 'in-session'), args, { timeout: 10000 })).stdout.trim();
const dbus = (...args) => command('qdbus6', ...args);
const demo = (method, ...args) => dbus('org.kde.KWinWindowStacks.Demo', '/Demo', `org.kde.KWinWindowStacks.Demo.${method}`, ...args.map(String));
let serial = 0;
async function snapshot(label, code = '') {
    const name = `stacks-multiscreen-${process.pid}-${++serial}`, file = resolve(build, `${name}.js`);
    await writeFile(file, `${code};callDBus('org.kde.KWinWindowStacks.Demo','/Demo','org.kde.KWinWindowStacks.Demo','Snapshot',JSON.stringify({active:workspace.activeWindow?workspace.activeWindow.caption:null,screens:workspace.screens.map(function(s){var r=s.geometry;return {name:s.name,x:r.x,y:r.y,width:r.width,height:r.height};}),windows:workspace.windowList().map(function(w){var r=w.frameGeometry;return {caption:w.caption,minimized:w.minimized,noBorder:w.noBorder,active:w.active,output:w.output?w.output.name:null,popup:w.popupWindow,x:r.x,y:r.y,width:r.width,height:r.height};})}));`);
    try {
        const id = await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadScript', file, name);
        await dbus('org.kde.KWin', `/Scripting/Script${id}`, 'org.kde.kwin.Script.run'); await pause(100);
        const state = JSON.parse(await demo('LastSnapshot')); evidence.snapshots.push({ label, ...state }); return state;
    } finally {
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', name).catch(() => {});
        await unlink(file).catch(() => {});
    }
}
function assert(condition, message) {
    evidence.assertions.push({ message, passed: Boolean(condition) }); console.log(`${condition ? 'PASS' : 'FAIL'} ${message}`);
    if (!condition) throw new Error(message);
}
const byName = (s, name) => s.windows.find(w => w.caption === name);
const bars = s => s.windows.filter(w => w.caption.startsWith('Window Stacks') && w.caption.includes('tab strip'));
const rectangle = w => [w.x, w.y, w.width, w.height];
const sameRectangle = (a,b) => rectangle(a).every((v,i) => Math.abs(v - rectangle(b)[i]) <= 1);
const input = async (...args) => { await command(resolve(build, 'input'), ...args.map(String)); await pause(160); };
const chord = (...codes) => input('chord', ...codes);
async function activate(name) {
    await snapshot(`activate ${name}`, `var w=workspace.windowList().find(w=>w.caption===${JSON.stringify(name)});if(w){w.minimized=false;workspace.activeWindow=w;}`);
    await pause(100);
}
async function reload() {
    const fresh = await mkdtemp('/tmp/kwin-stacks-multiscreen-');
    await cp(resolve(here, '../contents/ui'), resolve(fresh, 'ui'), { recursive: true }); evidence.source = fresh;
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', 'windowstacks'); await pause(150);
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadDeclarativeScript', resolve(fresh, 'ui/main.qml'), 'windowstacks');
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.start'); await pause(200);
}
async function formPair(names) { for (const name of names) { await activate(name); await chord(125,31); } }
function checkPair(state, names, label) {
    const pair = names.map(name => byName(state, name));
    assert(pair.every(Boolean), `${label}: both native demo windows exist`);
    assert(pair.filter(w => !w.minimized).length === 1, `${label}: exactly one member is visible`);
    assert(pair.every(w => w.noBorder), `${label}: server decorations are removed`);
    const shown = pair.find(w => !w.minimized);
    assert(bars(state).some(b => !b.popup && Math.abs(b.x-shown.x)<=1 && Math.abs(b.y+38-shown.y)<=1), `${label}: its non-popup strip is attached`);
    return shown;
}
async function clickFirstTab(state, names) {
    const shown = names.map(n => byName(state,n)).find(w => !w.minimized);
    const strip = bars(state).find(b => Math.abs(b.x-shown.x)<=1 && Math.abs(b.y+38-shown.y)<=1);
    if (!strip) throw new Error('Cannot find pair tab strip');
    const width = Math.max(64, Math.min(240, (strip.width - 119) / 2));
    await input('move', Math.round(strip.x+24+width/2), Math.round(strip.y+19)); await input('click');
}
const capture = label => command('bash', resolve(here,'capture.sh'), resolve(build,`multiscreen-${label}.png`));
const left = ['Blue notes','Green editor'], right = ['Amber custom header','Second-screen reference'];
let screens, baseline;
async function placeDemos() {
    for (const [index,names] of [[0,left],[1,right]]) {
        const output=screens[index], width=Math.min(700,output.width-100), height=Math.min(470,output.height-130);
        for (const [member,name] of names.entries()) {
            const r={x:output.x+50+member*50,y:output.y+70+member*40,width,height};
            await snapshot(`place ${name}`, `var w=workspace.windowList().find(w=>w.caption===${JSON.stringify(name)});if(w){w.minimized=false;w.setMaximize(false,false);w.frameGeometry=${JSON.stringify(r)};}`);
        }
    }
    await pause(350);
}
try {
    assert(JSON.parse(await demo('Report')).platform==='wayland','Multi-output demos use native Wayland');
    if(process.argv.includes('--reload'))await reload();
    let state=await snapshot('initial outputs'); screens=state.screens;
    assert(screens.length>=2,'Nested compositor exposes at least two native outputs');
    assert(screens[0].x!==screens[1].x||screens[0].y!==screens[1].y,'Outputs have distinct desktop geometries');
    if(!byName(state,right[1]))await demo('NewWindow',right[1],false);
    await placeDemos(); baseline=await snapshot('original ungrouped frames');
    await formPair(left); await formPair(right); state=await snapshot('two independent stacks');
    assert(bars(state).length===2,'Both output stacks display their strips simultaneously');
    checkPair(state,left,'first output'); checkPair(state,right,'second output'); await capture('two-stacks');
    await clickFirstTab(state,left); state=await snapshot('clicked left stack');
    assert(state.active===left[0],'Clicking first output strip selects its first tab');
    checkPair(state,right,'second output while first focused');
    await clickFirstTab(state,right); state=await snapshot('clicked right stack');
    assert(state.active===right[0],'Clicking second output strip selects its first tab');
    checkPair(state,right,'second output after switching tabs without moving the pointer');
    checkPair(state,left,'first output while second focused');

    await activate(left[0]); state=await snapshot('before moving first stack');
    const otherBefore=right.map(n=>byName(state,n)), moving=byName(state,left[0]);
    await input('drag',Math.round(moving.x+11),Math.round(moving.y-19),Math.round(moving.x+61),Math.round(moving.y+11));
    state=await snapshot('moved first stack');
    assert(Math.abs(byName(state,left[0]).x-moving.x)>=20,'Dragging first strip moves its stack');
    assert(right.every((n,i)=>sameRectangle(byName(state,n),otherBefore[i])),'Moving first stack leaves second stack geometry unchanged');
    const beforeResize=byName(state,left[0]);
    await input('drag',Math.round(beforeResize.x+beforeResize.width-15),Math.round(beforeResize.y+beforeResize.height-15),Math.round(beforeResize.x+beforeResize.width+35),Math.round(beforeResize.y+beforeResize.height+20),273,125);
    state=await snapshot('resized first stack');
    assert(Math.abs(byName(state,left[0]).width-beforeResize.width)>=20,'Native Meta-right-drag resizes first stack');
    assert(right.every((n,i)=>sameRectangle(byName(state,n),otherBefore[i])),'Resizing first stack leaves second stack geometry unchanged');
    checkPair(state,left,'resized first output');checkPair(state,right,'unmodified second output');await capture('moved-resized');

    await activate(right[0]);await chord(125,29,42,22);state=await snapshot('dissolved active second stack');
    assert(bars(state).length===1,'Dissolve shortcut removes only the active output stack');
    checkPair(state,left,'first output after other dissolved');
    assert(right.every(n=>!byName(state,n).minimized&&!byName(state,n).noBorder),'Dissolved output windows are restored');
    await formPair(right);await activate(right[0]);
    const closingIndex=JSON.parse(await demo('Report')).windows.find(w=>w.title===left[1]).index;
    await demo('Close',closingIndex);await pause(250);state=await snapshot('closed inactive first-output member');
    assert(!byName(state,left[1]),'Closing inactive grouped window removes it safely');
    assert(state.active===right[0],'Closing a background output member preserves other-output focus');
    checkPair(state,right,'second output after background close');
    assert(!byName(state,left[0]).minimized&&!byName(state,left[0]).noBorder,'Last member of first-output stack is restored');
    await dbus('org.kde.KWin','/Scripting','org.kde.kwin.Scripting.unloadScript','windowstacks');await pause(350);
    state=await snapshot('unloaded all stacks');
    assert(bars(state).length===0,'Unloading removes every stack strip');
    assert([left[0],...right].every(n=>!byName(state,n).minimized&&byName(state,n).noBorder===byName(baseline,n).noBorder),'Unloading restores windows from every output');
    assert([left[0],...right].every(n=>sameRectangle(byName(state,n),byName(baseline,n))),'Unloading restores original frames on both outputs');
    evidence.passed=true;
    if(process.argv.includes('--leave-ready')){
        await demo('NewWindow',left[1],false);await placeDemos();await reload();await formPair(left);await formPair(right);
        evidence.final=await snapshot('ready for user with two stacks');await capture('ready');
    }
}catch(error){evidence.passed=false;evidence.error=String(error.stack||error);console.error(evidence.error);process.exitCode=1;}
finally{evidence.finished=new Date().toISOString();await writeFile(resolve(build,'multiscreen-evidence.json'),JSON.stringify(evidence,null,2)+'\n');}
