import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink, cp, mkdtemp } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const run = promisify(execFile), here = dirname(fileURLToPath(import.meta.url));
const build = resolve(here, 'build'), root = resolve(here, '..');
const result = { assertions: [], snapshots: [], started: new Date().toISOString() };
const wait = ms => new Promise(r => setTimeout(r, ms));
const cmd = async (...args) => (await run(resolve(here, 'in-session'), args, { timeout: 8000 })).stdout.trim();
const dbus = (...args) => cmd('qdbus6', ...args);
const demo = (method, ...args) => dbus('org.kde.KWinWindowStacks.Demo', '/Demo', 'org.kde.KWinWindowStacks.Demo.' + method, ...args.map(String));
let count = 0;
async function script(code) {
    const name = `stacks-edges-${process.pid}-${++count}`, file = resolve(build, `${name}.js`);
    await writeFile(file, code);
    try {
        const id = await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadScript', file, name);
        await dbus('org.kde.KWin', `/Scripting/Script${id}`, 'org.kde.kwin.Script.run'); await wait(100);
    } finally {
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', name).catch(() => {});
        await unlink(file).catch(() => {});
    }
}
async function snapshot(label) {
    await script(`callDBus('org.kde.KWinWindowStacks.Demo','/Demo','org.kde.KWinWindowStacks.Demo','Snapshot',JSON.stringify({active:workspace.activeWindow?workspace.activeWindow.caption:null,windows:workspace.windowList().map(function(w){var r=w.frameGeometry;return {caption:w.caption,minimized:w.minimized,noBorder:w.noBorder,x:r.x,y:r.y,width:r.width,height:r.height};})}));`);
    const data = JSON.parse(await demo('LastSnapshot')); result.snapshots.push({ label, ...data }); return data;
}
function check(ok, message) {
    result.assertions.push({ message, passed: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${message}`);
    if (!ok) throw new Error(message);
}
const activate = async name => { await script(`var w=workspace.windowList().find(w=>w.caption===${JSON.stringify(name)});if(w){w.minimized=false;workspace.activeWindow=w;}`); await wait(100); };
const chord = async (...keys) => { await cmd(resolve(build, 'input'), 'chord', ...keys.map(String)); await wait(150); };
async function reload() {
    const fresh = await mkdtemp('/tmp/kwin-stacks-edges-');
    await cp(resolve(root, 'contents/ui'), resolve(fresh, 'ui'), { recursive: true });
    result.source = fresh;
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', 'windowstacks');
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadDeclarativeScript', resolve(fresh, 'ui/main.qml'), 'windowstacks');
    await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.start'); await wait(200);
}
async function groupThree() {
    await activate('Blue notes');
    await script('workspace.activeWindow.setMaximize(false,false);workspace.activeWindow.frameGeometry={x:120,y:120,width:760,height:500};');
    await wait(200); await chord(125,31);
    await activate('Green editor'); await chord(125,31);
    await activate('Amber custom header'); await chord(125,31);
}
try {
    await reload(); await groupThree();
    let state = await snapshot('grouped three');
    check(state.windows.filter(w => w.minimized).length === 2, 'Three-tab group contains exactly two hidden members');
    await demo('Dialog',2); await wait(250);
    state = await snapshot('grouped transient dialog');
    check(state.active === 'Stack demo dialog', 'Grouped tab can open and focus a native transient dialog');
    await cmd('bash',resolve(here,'capture.sh'),resolve(build,'edge-grouped-dialog.png'));
    await script('if(workspace.activeWindow.caption==="Stack demo dialog")workspace.activeWindow.closeWindow();'); await wait(200);
    state = await snapshot('closed grouped dialog');
    check(state.active === 'Amber custom header' && state.windows.filter(w=>w.minimized).length===2, 'Closing the dialog preserves the group and restores its active tab');
    await chord(125,29,22); // Amber becomes unrelated to the remaining two-tab group.
    await activate('Amber custom header'); await demo('Dialog',2); await wait(200);
    check((await snapshot('unrelated dialog focused')).active==='Stack demo dialog', 'Unrelated window dialog owns focus before background close');
    await demo('Close',0); await wait(300);
    state = await snapshot('background group member closed');
    check(state.active==='Stack demo dialog', 'Closing a background grouped member preserves unrelated dialog focus');
    const green=state.windows.find(w=>w.caption==='Green editor');
    check(green && !green.minimized && !green.noBorder, 'Closing a grouped member safely restores the remaining peer');
    await script('if(workspace.activeWindow.caption==="Stack demo dialog")workspace.activeWindow.closeWindow();');
    await demo('NewWindow', 'Blue notes', false);
    await demo('NewWindow', 'Close-case reference', false);
    await reload();
    await activate('Close-case reference');
    await groupThree();
    await demo('Close', 2); await wait(300);
    state = await snapshot('closed active member of three');
    check(['Blue notes', 'Green editor'].includes(state.active), 'Closing the active tab focuses a remaining stack member');
    check(state.windows.some(w => w.caption === 'Window Stacks — tab strip'), 'Closing the active tab preserves the remaining strip');
    result.passed = true;
} catch(error) {
    result.passed=false; result.error=String(error.stack||error); console.error(result.error); process.exitCode=1;
} finally {
    // Refresh only our disposable demo so the user receives all three windows intact.
    await demo('Quit').catch(()=>{}); await wait(200);
    const child=spawn(resolve(here,'in-session'),[resolve(build,'demo')],{detached:true,stdio:'ignore'}); child.unref();
    for(let i=0;i<30;++i){try{await demo('Report');break;}catch{await wait(100);}}
    await reload(); await groupThree();
    result.final = await snapshot('ready for user');
    await cmd('bash',resolve(here,'capture.sh'),resolve(build,'ready-for-user.png'));
    result.finished=new Date().toISOString();
    await writeFile(resolve(build,'edge-evidence.json'),JSON.stringify(result,null,2)+'\n');
}
