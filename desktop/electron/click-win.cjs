const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');

const MOUSEINPUT = koffi.struct('GoldmMouse', {
  dx: 'int32',
  dy: 'int32',
  mouseData: 'uint32',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr'
});

const INPUT = koffi.struct('GoldmInput', {
  type: 'uint32',
  mi: MOUSEINPUT
});

const POINT = koffi.struct('GoldmPoint', {
  x: 'int32',
  y: 'int32'
});

const WindowFromPoint = user32.func('void * __stdcall WindowFromPoint(GoldmPoint pt)');
const GetAncestor = user32.func('void * __stdcall GetAncestor(void *hwnd, uint32 flags)');
const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32 *pid)');
const GetCurrentThreadId = kernel32.func('uint32 __stdcall GetCurrentThreadId()');
const AttachThreadInput = user32.func('bool __stdcall AttachThreadInput(uint32 attach, uint32 attachTo, bool on)');
const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(void *hwnd)');
const BringWindowToTop = user32.func('bool __stdcall BringWindowToTop(void *hwnd)');
const SetWindowPos = user32.func('bool __stdcall SetWindowPos(void *hwnd, void *insertAfter, int x, int y, int cx, int cy, uint32 flags)');
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const SendInput = user32.func('uint32 __stdcall SendInput(uint32 count, GoldmInput *inputs, int size)');
const keybd_event = user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr extra)');
const GetLastError = kernel32.func('uint32 __stdcall GetLastError()');

const INPUT_SIZE = koffi.sizeof(INPUT);
const LEFT_DOWN = 0x0002;
const LEFT_UP = 0x0004;
const SWP_NOMOVE_NOSIZE_SHOW = 0x0001 | 0x0002 | 0x0040;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function processId(hwnd) {
  if (!hwnd) return 0;
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  return pid[0] >>> 0;
}

function rootWindow(hwnd) {
  const root = hwnd ? GetAncestor(hwnd, 2) : hwnd;
  return root || hwnd;
}

function focusWindow(hwnd) {
  const root = rootWindow(hwnd);
  const foreground = GetForegroundWindow();
  const foregroundThread = foreground ? GetWindowThreadProcessId(foreground, [0]) : 0;
  const currentThread = GetCurrentThreadId();
  keybd_event(0x12, 0, 0, 0);
  if (foregroundThread) AttachThreadInput(currentThread, foregroundThread, true);
  SetWindowPos(root, null, 0, 0, 0, 0, SWP_NOMOVE_NOSIZE_SHOW);
  BringWindowToTop(root);
  const focused = SetForegroundWindow(root);
  if (foregroundThread) AttachThreadInput(currentThread, foregroundThread, false);
  keybd_event(0x12, 0, 2, 0);
  return focused;
}

function button(flag) {
  const sent = SendInput(1, [{
    type: 0,
    mi: { dx: 0, dy: 0, mouseData: 0, dwFlags: flag, time: 0, dwExtraInfo: 0 }
  }], INPUT_SIZE);
  if (!sent) console.error('SendInput failed', GetLastError());
  return sent;
}

async function clickPhysical(x, y, ownPid) {
  let hwnd = WindowFromPoint({ x, y });
  if (processId(hwnd) === ownPid) {
    await sleep(150);
    hwnd = WindowFromPoint({ x, y });
  }
  if (!hwnd || processId(hwnd) === ownPid) {
    console.error('Buy click stayed on GoldM at', x, y);
    return false;
  }
  focusWindow(hwnd);
  await sleep(250);
  SetCursorPos(x, y);
  await sleep(40);
  SetCursorPos(x, y);
  if (!button(LEFT_DOWN)) return false;
  await sleep(90);
  if (!button(LEFT_UP)) return false;
  return true;
}

function tap(vk) {
  keybd_event(vk, 0, 0, 0);
  keybd_event(vk, 0, 2, 0);
}

function selectAll() {
  keybd_event(0x11, 0, 0, 0);
  tap(0x41);
  keybd_event(0x11, 0, 2, 0);
}

function keyFor(character) {
  if (character >= '0' && character <= '9') return character.charCodeAt(0);
  if (character === '.') return 0xbe;
  return 0;
}

async function typeText(text) {
  for (const character of text) {
    const key = keyFor(character);
    if (!key) continue;
    tap(key);
    await sleep(30);
  }
}

async function fillPhysical(x, y, text, ownPid) {
  const clicked = await clickPhysical(x, y, ownPid);
  if (!clicked) return false;
  await sleep(160);
  selectAll();
  await sleep(50);
  await typeText(text);
  console.log('Lot size typed', text, 'at', x, y);
  return true;
}

module.exports = { clickPhysical, fillPhysical };
