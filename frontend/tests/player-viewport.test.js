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
const flipHook = src('components', 'video', 'useCameraFlip.ts');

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
ok(/<VideoViewportControls/.test(join) && /absolute bottom-16 right-3 z-30/.test(join), 'join page shows the hover/tap pill above the call-control bar');
ok(!/onClick=\{onToggleFit\}/.test(join) && !/aria-pressed=\{videoFit === 'cover'\}/.test(join), 'join bottom bar no longer carries its own always-visible Fit/Fullscreen buttons');
ok(/data-no-fs/.test(join.slice(join.indexOf('absolute bottom-0 left-0 right-0'), join.indexOf('absolute bottom-0 left-0 right-0') + 400)), 'join call-control bar does not toggle the hover/tap controls');
ok(/onClick=\{flipCamera\}/.test(join) && /SwitchCamera/.test(join), 'join page keeps its existing Switch camera button');

// --- studio
ok(/usePlayerViewport\(\)/.test(studio) && /ref=\{playerRef\} className="player-container/.test(studio), 'studio attaches playerRef to its .player-container');
ok(/<VideoViewportControls/.test(studio) && /videoFit=\{videoFit\}/.test(studio), 'studio shows the pill and passes fit to the live publisher view');
ok(/videoFitRef\.current === 'contain'/.test(studio) && /querySelector\('video'\)/.test(studio), 'studio updates the imperative preview <video> class when fit changes');
ok(/data-testid="public-share-btn"/.test(studio), 'studio Share Link region untouched');

// --- hover / tap reveal
ok(/controlsVisible/.test(hook) && /useState\(false\)/.test(hook), 'controls start hidden');
ok(/addEventListener\('pointermove'/.test(hook) && /addEventListener\('pointerleave'/.test(hook) && /addEventListener\('pointerup'/.test(hook), 'hover (pointermove/leave) and tap (pointerup) listeners present');
ok(/pointerType === 'touch'/.test(hook), 'touch is handled separately from mouse');
ok(/CONTROLS_IDLE_MS = 2500/.test(hook) && /CONTROLS_TOUCH_IDLE_MS = 3500/.test(hook), 'controls auto-hide after idle');
ok(/focusin/.test(hook) && /:focus-visible/.test(hook) && /\[data-viewport-controls\]:hover/.test(hook), 'controls stay open for keyboard focus and while the pointer rests on them');
ok(/REVEAL_TOUCH_ATTR/.test(hook) && /dataset\[REVEAL_TOUCH_ATTR\]/.test(hook), 'touch reveal records a timestamp for ghost-click protection');
ok(/onClickCapture=\{swallowGhostClick\}/.test(controls) && /GHOST_CLICK_MS/.test(controls) && /stopPropagation/.test(controls), 'controls swallow the ghost click of the revealing tap');
ok(/opacity-0 pointer-events-none/.test(controls) && /visible \? 'opacity-100'/.test(controls), 'hidden controls are invisible and not clickable');
ok(/data-viewport-controls/.test(controls) && /data-no-fs/.test(controls), 'controls are marked so taps/double-clicks on them are ignored by the player');
for (const [name, code] of [['watch', watch], ['studio', studio]]) {
  ok(/visible=\{controlsVisible\}/.test(code) && /showFit=\{fitMatters\}/.test(code), name + ' passes hover/tap visibility and fitMatters to the controls');
}
ok(/visible=\{controlsVisible\}/.test(join) && /showFit=\{fitMatters\}/.test(join), 'join passes hover/tap visibility and fitMatters to the controls');

// --- Fit/Fill relevance + flip camera: transpile and run the pure helpers
{
  const compile = (code, file) => { const f = path.join(tmp2, file); fs.writeFileSync(f, ts.transpileModule(code, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText); return f; };
  var tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-vp2-'));
  const Mod = require('module');
  const orig = Mod._resolveFilename;
  const stubs = {
    react: { useCallback: (f) => f, useEffect: () => {}, useRef: (v) => ({ current: v }), useState: (v) => [v, () => {}] },
    '@livekit/components-react': { useLocalParticipant: () => ({}) },
    'livekit-client': { Track: { Source: { Camera: 'camera' } } },
  };
  Mod._resolveFilename = function (req, ...a) { return stubs[req] ? req : orig.call(this, req, ...a); };
  for (const k of Object.keys(stubs)) require.cache[k] = { id: k, filename: k, loaded: true, exports: stubs[k] };
  const vp = require(compile(hook, 'hook2.js'));
  const cf = require(compile(flipHook, 'flip.js'));
  Mod._resolveFilename = orig;
  ok(vp.aspectsDiffer(1920, 1080, 1280, 720) === false, 'Fit irrelevant: 16:9 video in a 16:9 player');
  ok(vp.aspectsDiffer(1920, 1080, 390, 844) === true, 'Fit relevant: 16:9 video in a portrait phone (fullscreen)');
  ok(vp.aspectsDiffer(1080, 1920, 1280, 720) === true, 'Fit relevant: portrait video in a landscape player');
  ok(vp.aspectsDiffer(1280, 720, 1278, 720) === false, 'tiny rounding differences do not count');
  ok(vp.aspectsDiffer(0, 0, 100, 100) === false && vp.aspectsDiffer(100, 100, 0, 0) === false, 'no video or no box -> Fit hidden');
  const cams = [{ deviceId: 'a' }, { deviceId: 'b' }, { deviceId: 'c' }];
  ok(cf.pickNextCameraId(cams, 'a') === 'b' && cf.pickNextCameraId(cams, 'c') === 'a', 'next camera cycles and wraps');
  ok(cf.pickNextCameraId(cams, undefined) === 'a' || cf.pickNextCameraId(cams, undefined) === 'b', 'unknown current camera still picks one');
  ok(cf.pickNextCameraId([{ deviceId: 'a' }], 'a') === undefined && cf.pickNextCameraId([], 'a') === undefined, 'a single camera cannot be flipped');
  try { fs.rmSync(tmp2, { recursive: true, force: true }); } catch {}
}
ok(/facingMode: settings\.facingMode === 'user' \? 'environment' : 'user'/.test(flipHook) && /restartTrack/.test(flipHook), 'phones flip front/back with restartTrack({facingMode})');
ok(/deviceId: \{ exact: next \}/.test(flipHook), 'desktops with several webcams cycle by deviceId');
ok(/n > 1/.test(flipHook) && /isCameraEnabled/.test(flipHook), 'flip is offered only when the camera is on and more than one camera exists');
ok(/useCameraFlip\(/.test(watch) && /canFlipCamera=\{canFlip && canPublish\}/.test(watch), 'watch page: video guests can switch cameras');
ok(/useCameraFlip\(/.test(studio) && /flipPreviewCamera/.test(studio) && /onFlipChange/.test(studio), 'studio: switch camera works off-air and live');
ok(/\.player-container video\.object-contain[\s\S]{0,60}object-fit: contain !important/.test(css) && /\.player-container video\.object-cover[\s\S]{0,60}object-fit: cover !important/.test(css), 'globals.css beats LiveKit stylesheet cascade for object-contain/object-cover');
ok(/video=\{selectedVideo \? \{ deviceId: selectedVideo \} : true\}/.test(studio) && /audio=\{selectedAudio \? \{ deviceId: selectedAudio \} : true\}/.test(studio), 'studio Go Live preserves selected/flipped camera and microphone');
ok(/after\.deviceId === settings\.deviceId/.test(flipHook), 'useCameraFlip falls back to deviceId cycling if facingMode constraint leaves device unchanged');
ok(/touchDownRef/.test(hook) && /ResizeObserver/.test(hook), 'usePlayerViewport distinguishes scroll swipes from taps and observes player resize cleanly');

try { assert.strictEqual(fail, 0, `${fail} assertion(s) failed`); } catch (e) { console.error(e.message); process.exit(1); }
console.log('OK player viewport guard');
