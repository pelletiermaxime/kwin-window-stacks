import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile, unlink, cp, mkdtemp } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execute = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const build = resolve(here, 'build');
const evidence = { started: new Date().toISOString(), assertions: [], snapshots: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let serial = 0;
const command = async (...args) => (await execute(resolve(here, 'in-session'), args, { timeout: 8000 })).stdout.trim();
const dbus = (...args) => command('qdbus6', ...args);
const demo = (...args) => dbus('org.kde.KWinWindowStacks.Demo', '/Demo', 'org.kde.KWinWindowStacks.Demo.' + args.shift(), ...args.map(String));
const input = async (...args) => { await command(resolve(build, 'input'), ...args.map(String)); await pause(180); };
const chord = (...codes) => input('chord', ...codes);

async function script(source) {
    const name = `stacks-smoke-${process.pid}-${++serial}`;
    const file = resolve(build, `${name}.js`);
    await writeFile(file, source);
    try {
        const id = await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadScript', file, name);
        if (!/^\d+$/.test(id)) throw new Error(`Cannot load helper: ${id}`);
        await dbus('org.kde.KWin', `/Scripting/Script${id}`, 'org.kde.kwin.Script.run');
        await pause(100);
    } finally {
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', name).catch(() => {});
        await unlink(file).catch(() => {});
    }
}

async function snapshot(label = '') {
    const token = `${process.pid}-${serial}-${Date.now()}`;
    await script(`
var data = { token: ${JSON.stringify(token)}, active: workspace.activeWindow ? workspace.activeWindow.caption : null,
    windows: workspace.windowList().map(function(w) { var r = w.frameGeometry; return {
        caption: w.caption, minimized: w.minimized, noBorder: w.noBorder, active: w.active, maximizeMode: w.maximizeMode,
        normalWindow: w.normalWindow,
        x: r.x, y: r.y, width: r.width, height: r.height,
        desktops: w.desktops.map(function(d) { return d.id; }), onAllDesktops: w.onAllDesktops
    }; }) };
callDBus('org.kde.KWinWindowStacks.Demo', '/Demo', 'org.kde.KWinWindowStacks.Demo', 'Snapshot', JSON.stringify(data));`);
    for (let i = 0; i < 20; ++i) {
        const raw = await demo('LastSnapshot');
        if (raw) {
            const state = JSON.parse(raw);
            if (state.token === token) {
                if (label) evidence.snapshots.push({ label, ...state });
                return state;
            }
        }
        await pause(50);
    }
    throw new Error('Timed out reading KWin snapshot');
}

function assert(condition, message) {
    evidence.assertions.push({ message, passed: Boolean(condition) });
    console.log(`${condition ? 'PASS' : 'FAIL'} ${message}`);
    if (!condition) throw new Error(message);
}
async function activate(caption) {
    await script(`var w = workspace.windowList().find(function(w) { return w.caption === ${JSON.stringify(caption)}; }); if(w) { w.minimized = false; workspace.activeWindow = w; }`);
    await pause(150);
}
const named = (state, caption) => state.windows.find(w => w.caption === caption);
const rect = w => [w.x, w.y, w.width, w.height];
async function group(captions, label) {
    const state = await snapshot(label);
    const windows = captions.map(caption => named(state, caption));
    assert(windows.every(Boolean), `${label}: members exist`);
    assert(windows.filter(w => !w.minimized).length === 1, `${label}: exactly one tab is visible`);
    assert(windows.every(w => w.noBorder), `${label}: individual server decorations are removed`);
    // A minimized Wayland client can defer acknowledging its requested size until shown.
    assert(windows.every(w => w.x === windows[0].x && w.y === windows[0].y), `${label}: members share the content position`);
    return state;
}
async function clickTab(state, index, count) {
    const current = state.windows.find(w => w.active && w.normalWindow);
    if (!current) throw new Error('No active application for tab coordinates');
    const tabWidth = Math.max(64, Math.min(240, (current.width - 117 - (count - 1) * 2) / count));
    await input('move', Math.round(current.x + 24 + index * (tabWidth + 2) + tabWidth / 2), Math.round(current.y - 19));
    await input('click');
}

await mkdir(build, { recursive: true });
try {
    const report = JSON.parse(await demo('Report'));
    assert(report.platform === 'wayland', 'Demo is running with the native Wayland Qt backend');
    if (process.argv.includes('--reload')) {
        const fresh = await mkdtemp('/tmp/kwin-stacks-smoke-');
        await cp(resolve(here, '../contents/ui'), resolve(fresh, 'ui'), { recursive: true });
        evidence.source = fresh;
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', 'windowstacks'); await pause(150);
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.loadDeclarativeScript', resolve(fresh, 'ui/main.qml'), 'windowstacks');
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.start'); await pause(200);
    }
    if (process.argv.includes('--same-output')) {
        await script(`var g=workspace.screens[0].geometry;['Blue notes','Green editor','Amber custom header'].forEach(function(name,i){var w=workspace.windowList().find(w=>w.caption===name);if(w){w.minimized=false;w.setMaximize(false,false);w.frameGeometry={x:g.x+50+i*70,y:g.y+70+i*50,width:600,height:430};}});`);
        await pause(350);
    }
    await chord(125, 29, 42, 22); // Clear any prior group using the production shortcut.
    const initial = await snapshot('initial');
    const blue = named(initial, 'Blue notes');
    const green = named(initial, 'Green editor');
    const amber = named(initial, 'Amber custom header');
    assert(blue && green && amber, 'All three demo windows are available');

    await activate('Blue notes'); await chord(125, 31); await chord(125, 56, 1);
    await activate('Green editor'); await chord(125, 31);
    assert(!(await snapshot('selection cancelled')).windows.some(w => w.caption === 'Window Stacks — tab strip'),
        'Win+Alt+Escape cancels selection without grouping the next window');
    await chord(125, 56, 1);

    await activate('Blue notes'); await chord(125, 31);
    await activate('Green editor'); await chord(125, 31);
    let state = await group(['Blue notes', 'Green editor'], 'two tabs');
    assert(state.active === 'Green editor', 'Joining selects the second window');
    await clickTab(state, 0, 2);
    state = await group(['Blue notes', 'Green editor'], 'clicked first tab');
    assert(state.active === 'Blue notes', 'Real pointer click selects the first tab');

    await activate('Amber custom header'); await chord(125, 31);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'three tabs including custom header');
    assert(state.active === 'Amber custom header', 'Joining selects the app-drawn-header window');
    await command('bash', resolve(here, 'capture.sh'), resolve(build, 'smoke-three-tabs.png'));
    evidence.screenshot = resolve(build, 'smoke-three-tabs.png');
    await chord(125, 56, 109);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'keyboard cycled');
    assert(state.active === 'Blue notes', 'Next-tab shortcut wraps to the first window');
    await chord(125, 56, 104);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'keyboard cycled backward');
    assert(state.active === 'Amber custom header', 'Previous-tab shortcut wraps to the last window');

    await chord(125, 105);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'native quick tile');
    const tiled = named(state, state.active);
    const tiledBar = named(state, 'Window Stacks — tab strip');
    assert(tiledBar && tiledBar.x === tiled.x && tiledBar.y + 38 === tiled.y && tiledBar.width === tiled.width,
        'Native quick tiling keeps the strip attached inside the output');
    assert(tiledBar.y >= 0, 'Quick-tiled strip remains on screen');
    await chord(125, 56, 109);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'cycle after quick tile');
    assert(JSON.stringify(rect(named(state, state.active))) === JSON.stringify(rect(tiled)),
        'Switching tabs preserves the native tile rectangle');

    await chord(125, 104);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'native maximize');
    const maximized = named(state, state.active);
    await input('drag', Math.round(maximized.x + maximized.width - 15), Math.round(maximized.y + maximized.height - 15),
        Math.round(maximized.x + maximized.width - 95), Math.round(maximized.y + maximized.height - 75), 273, 125);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'native resize after maximize');
    assert(named(state, state.active).width < maximized.width, 'Native resize changes a maximized stack');
    await chord(125, 104);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'maximize after native resize');
    assert(JSON.stringify(rect(named(state, state.active))) === JSON.stringify(rect(maximized)),
        'Maximize works again after a native resize clears the maximized state');

    await clickTab(state, 1, 3);
    state = await snapshot('second tab selected before wheel');
    assert(state.active === 'Green editor', 'Pointer selects a middle tab');
    const wheelBar = named(state, 'Window Stacks — tab strip');
    await input('move', Math.round(wheelBar.x + 100), Math.round(wheelBar.y + 1));
    await input('wheel', 1, 14);
    assert((await snapshot('partial wheel step')).active === 'Green editor', 'Fractional wheel events do not skip tabs');
    await input('wheel', 1);
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'wheel cycled');
    assert(state.active !== 'Green editor', 'Wheel event changes the active tab');

    const beforeMove = named(state, state.active);
    await input('drag', Math.round(beforeMove.x + 11), Math.round(beforeMove.y - 19), Math.round(beforeMove.x + 91), Math.round(beforeMove.y + 31));
    state = await group(['Blue notes', 'Green editor', 'Amber custom header'], 'dragged stack');
    const afterMove = named(state, state.active);
    assert(Math.abs(afterMove.x - beforeMove.x) >= 40 && Math.abs(afterMove.y - beforeMove.y) >= 20, 'Real strip dragging moves the whole stack');

    await activate('Amber custom header'); await chord(125, 29, 22);
    state = await group(['Blue notes', 'Green editor'], 'detached custom header');
    const detached = named(state, 'Amber custom header');
    assert(!detached.minimized && detached.noBorder === amber.noBorder, 'Detach restores the custom-header window');

    if (process.argv.includes('--close')) {
        const closingIndex = JSON.parse(await demo('Report')).windows.find(w => w.title === 'Green editor').index;
        await demo('Close', closingIndex); await pause(250);
        state = await snapshot('closed second of two tabs');
        assert(!named(state, 'Green editor'), 'Closing a grouped native window removes it');
        assert(!named(state, 'Blue notes').minimized && named(state, 'Blue notes').noBorder === blue.noBorder, 'Last remaining tab is restored automatically after closing its peer');
    } else {
        await chord(125, 29, 22); await pause(250);
        state = await snapshot('detached second of two tabs');
        assert(!named(state, 'Blue notes').minimized && !named(state, 'Green editor').minimized, 'Detaching from two tabs restores both windows automatically');
    }

    await activate('Blue notes'); await chord(125, 31);
    await activate('Amber custom header'); await chord(125, 31);
    await group(['Blue notes', 'Amber custom header'], 'regrouped');
    await chord(125, 29, 42, 22);
    state = await snapshot('dissolved');
    assert(['Blue notes', 'Amber custom header'].every(name => !named(state, name).minimized), 'Dissolve restores every window from minimization');
    assert(named(state, 'Blue notes').noBorder === blue.noBorder && named(state, 'Amber custom header').noBorder === amber.noBorder, 'Dissolve restores original decoration choices');
    await pause(350);
    state = await snapshot('dissolve geometry settled');
    assert(JSON.stringify(rect(named(state, 'Blue notes'))) === JSON.stringify(rect(blue)), 'Dissolve restores the original server-decorated frame rectangle');
    assert(JSON.stringify(rect(named(state, 'Amber custom header'))) === JSON.stringify(rect(amber)), 'Dissolve restores the original custom-header frame rectangle');

    await activate('Blue notes');
    await script(`workspace.activeWindow.setMaximize(true, false);`);
    await pause(350);
    const halfMaximized = await snapshot('vertical maximize baseline');
    const originalMaximize = named(halfMaximized, 'Blue notes').maximizeMode;
    assert(originalMaximize !== 0 && originalMaximize !== 3, 'Half-maximized restoration case uses exactly one maximized axis');
    await chord(125, 31);
    await activate('Amber custom header'); await chord(125, 31);
    state = await group(['Blue notes', 'Amber custom header'], 'grouped half-maximized window');
    const halfCurrent = named(state, state.active);
    await input('drag', Math.round(halfCurrent.x + 11), Math.round(halfCurrent.y - 19),
        Math.round(halfCurrent.x + 71), Math.round(halfCurrent.y + 1));
    await chord(125, 29, 42, 22); await pause(350);
    state = await snapshot('half-maximized restored');
    assert(named(state, 'Blue notes').maximizeMode === originalMaximize, 'Dissolve restores the correct single maximized axis');
    assert(JSON.stringify(rect(named(state, 'Blue notes'))) === JSON.stringify(rect(named(halfMaximized, 'Blue notes'))),
        'Dissolve restores the complete half-maximized frame after moving the stack');

    if (process.argv.includes('--unload')) {
        await activate('Blue notes'); await chord(125, 31);
        await activate('Amber custom header'); await chord(125, 31);
        await group(['Blue notes', 'Amber custom header'], 'before unloading script');
        await dbus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting.unloadScript', 'windowstacks');
        await pause(500);
        state = await snapshot('script unloaded');
        assert(['Blue notes', 'Amber custom header'].every(name => !named(state, name).minimized), 'Unloading the script restores all grouped windows');
        assert(named(state, 'Blue notes').noBorder === blue.noBorder && named(state, 'Amber custom header').noBorder === amber.noBorder, 'Unloading restores original decoration choices');
    }
    evidence.passed = true;
} catch (error) {
    evidence.passed = false;
    evidence.error = String(error.stack || error);
    console.error(evidence.error);
    process.exitCode = 1;
} finally {
    evidence.finished = new Date().toISOString();
    await writeFile(resolve(build, 'smoke-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
}
