// Regression guard: shared player viewport hook (Fit/Fill + Fullscreen), CSS, and wiring in the three player screens.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const os = require('os');
const assert = require('assert');

const src = (...p) => fs.readFileSync(path.join(__dirname, '..', 'src', ...p), 'utf8');
const hook = src('components', 'video', 'usePlayerViewport.ts');
const controls = src('components', 'video', 'VideoViewportControls.tsx');
const css = src('app', 'globals.css');
const watch = src('app', 'stream', '[id]', 'StreamPlayerClient.tsx');
const join = src('app', 'join', '[tokenSlug]', 'JoinPrivateStreamClient.tsx');
const studio = src('app', 'studio', '[id]', 'StudioClient.tsx');

let fail = 0;
const ok = (c, m) => {
  if (!c) { fail++; console.error('FAIL', m); } else console.log('PASS', m);
};

// --- hook source guards
ok(/export function usePlayerViewport/.test(hook) && /export type VideoFit = 'contain' \| 'cover'/.test(hook), 'hook exports usePlayerViewport and VideoFit');
ok(/VIDEO_FIT_STORAGE_KEY = 'pd_video_fit'/.test(hook), 'fit preference persisted under pd_video_fit');
ok(/useState<VideoFit>\('contain'\)/.test(hook), 'Fit (object-contain) is the default');
ok(/try \{[\s\S]*localStorage\.getItem[\s\S]*\} catch/.test(hook) && /try \{[\s\S]*localStorage\.setItem[\s\S]*\} catch/.test(hook), 'localStorage reads and writes are wrapped in try/catch');
ok(/requestFullscreen/.test(hook) && /webkitRequestFullscreen/.test(hook) && /webkitExitFullscreen/.test(hook), 'native + webkit fullscreen supported');
ok(/fullscreenchange/.test(hook) && /webkitfullscreenchange/.test(hook), 'fullscreenchange listeners present');
ok(/pd-pseudo-fullscreen/.test(hook) && /e\.key === 'Escape'/.test(hook), 'pseudo fullscreen fallback with Escape handler');
ok(/pd-fullscreen-lock/.test(hook) && /classList\.remove\(BODY_LOCK_CLASS\)/.test(hook), 'body scroll lock added and released (also on unmount)');
ok(/dblclick/.test(hook) && /button, a, input, textarea, select, \[data-no-fs\]/.test(hook), 'double-click toggles fullscreen but ignores interactive targets');
ok(/e\.key === 'f'/.test(hook) && /!e\.ctrlKey && !e\.metaKey && !e\.altKey/.test(hook) && /isContentEditable/.test(hook), '"f" shortcut ignores modifiers and editable fields');

// --- logic: transpile the hook and exercise pure parts with a fake React + DOM
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-vp-'));
const out = ts.transpileModule(hook, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText;
fs.writeFileSync(path.join(tmp, 'hook.js'), out);
const store = {};
global.window = { localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } } };
const Module = require('module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'react' ? 'react' : origResolve.call(this, req, ...a); };
require.cache['react'] = { id: 'react', filename: 'react', loaded: true, exports: { useCallback: (f) => f, useEffect: () => {}, useRef: (v) => ({ current: v }), useState: (v) => [v, () => {}] } };
const mod = require(path.join(tmp, 'hook.js'));
ok(mod.VIDEO_FIT_STORAGE_KEY === 'pd_video_fit' && mod.PSEUDO_FULLSCREEN_CLASS === 'pd-pseudo-fullscreen', 'runtime exports match expected constants');
Module._resolveFilename = origResolve;
delete global.window;
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}

// --- CSS
ok(/\.player-container:fullscreen/.test(css) && /\.player-container:-webkit-full-screen/.test(css) && /\.player-container\.pd-pseudo-fullscreen/.test(css), 'globals.css has :fullscreen, :-webkit-full-screen and pseudo-fullscreen rules');
ok(/100dvh/.test(css) && /aspect-ratio: auto !important/.test(css) && /border-radius: 0 !important/.test(css) && /z-index: 9999/.test(css), 'fullscreen rules strip aspect-ratio/radius/border and sit above the page');
ok(/body\.pd-fullscreen-lock/.test(css), 'page scroll is locked during pseudo fullscreen');

// --- controls
ok(/data-testid="video-fit-toggle"/.test(controls) && /data-testid="video-fullscreen-toggle"/.test(controls), 'controls expose fit + fullscreen test ids');
ok(/aria-pressed/.test(controls) && /aria-label/.test(controls) && /min-h-\[36px\]/.test(controls), 'controls are accessible with >=36px touch targets');
ok(/video-overlay/.test(controls) && /text-white/.test(controls), 'controls are a video-overlay (stay white in light mode)');
ok(/L\('Fit', 'फिट'\)/.test(controls) && /L\('Fullscreen', 'फ़ुलस्क्रीन'\)/.test(controls), 'controls are bilingual');

// --- watch page
ok(/usePlayerViewport\(\)/.test(watch) && /ref=\{playerRef\} data-fs-disabled=\{/.test(watch), 'watch page attaches playerRef to .player-container and disables fullscreen on offline/login/scheduled cards');
ok(/data-fs-disabled/.test(hook) && /\}, \[toggleFullscreen\]\)/.test(hook), 'hook enforces data-fs-disabled guard and memoizes dblclick listener');
ok(/videoFit === 'contain' \? 'object-contain' : 'object-cover'/.test(watch) && !/<VideoTrack trackRef=\{panditCam as any\} className="w-full h-full object-cover"/.test(watch), 'watch VideoTrack switches contain/cover');
ok(/<VideoViewportControls/.test(watch) && /absolute bottom-3 right-3 z-30/.test(watch), 'watch page shows the pill at bottom-3 right-3');
ok(/data-testid="video-guest-tile"/.test(watch) && /video-overlay absolute bottom-14 right-3 z-30" data-testid="video-guest-tile"/.test(watch), 'video-guest tile still sits at bottom-14 right-3 (above the pill)');
ok(!/VideoViewportControls[\s\S]{0,300}bottom-14/.test(watch.slice(watch.indexOf('<VideoViewportControls'))), 'pill itself does not use bottom-14');
const lkIdx = watch.indexOf('<LiveKitRoom');
ok(lkIdx > 0 && watch.indexOf('<VideoViewportControls') > lkIdx, 'pill is only rendered in the LiveKitRoom branch (never over scheduled/login/zero-balance cards)');

// --- private join page
ok(/usePlayerViewport\(\)/.test(join) && /ref=\{playerRef\} className="player-container/.test(join), 'join page attaches playerRef to .player-container');
ok(/fit=\{videoFit\}/.test(join) && !/fit="contain"/.test(join), 'join main tile uses the shared fit state (no hardcoded contain)');
ok(/data-testid="video-fit-toggle"/.test(join) && /data-testid="video-fullscreen-toggle"/.test(join), 'join bottom bar has Fit/Fill and Fullscreen buttons');
ok(join.indexOf('data-testid="video-fullscreen-toggle"') < join.indexOf("aria-label={L('Leave session'"), 'join buttons sit before Leave in the bottom bar');

// --- studio
ok(/usePlayerViewport\(\)/.test(studio) && /ref=\{playerRef\} className="player-container/.test(studio), 'studio attaches playerRef to its .player-container');
ok(/<VideoViewportControls/.test(studio) && /videoFit=\{videoFit\}/.test(studio), 'studio shows the pill and passes fit to the live publisher view');
ok(/videoFitRef\.current === 'contain'/.test(studio) && /querySelector\('video'\)/.test(studio), 'studio updates the imperative preview <video> class when fit changes');
ok(/data-testid="public-share-btn"/.test(studio), 'studio Share Link region untouched');

try { assert.strictEqual(fail, 0, `${fail} assertion(s) failed`); } catch (e) { console.error(e.message); process.exit(1); }
console.log('OK player viewport guard');
