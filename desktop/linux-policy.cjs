'use strict';

// Linux preview deliberately uses the X11 protocol, including under XWayland.
// Native Wayland cannot provide the global geometry used by this companion.
function linuxSession(env = process.env) {
  const display = String(env.DISPLAY || '').trim();
  const wayland = String(env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland' || !!env.WAYLAND_DISPLAY;
  if (!display || /[\r\n\0]/.test(display)) {
    throw new Error(wayland
      ? 'Linux preview requires XWayland and DISPLAY. Native Wayland floating windows are not supported.'
      : 'Linux preview requires a graphical X11 session with DISPLAY. Start it from your desktop session.');
  }
  return { backend: 'x11', displaySession: wayland ? 'xwayland-experimental' : 'x11-preview', display };
}

function assertLinuxRuntime({ platform = process.platform, arch = process.arch, node = process.versions.node,
  uid = typeof process.getuid === 'function' ? process.getuid() : null, env = process.env, argv = process.argv, requireDisplay = true } = {}) {
  if (platform !== 'linux') throw new Error('This command is only for Linux. No installation was changed.');
  if (!['x64', 'arm64'].includes(arch)) throw new Error('Linux preview requires x64 or arm64.');
  if (Number(String(node).split('.')[0]) < 24) throw new Error('Install Node.js 24 or newer with npm.');
  if (uid === 0) throw new Error('Run the whale as your regular desktop user, without sudo. Chromium sandbox remains enabled.');
  if (env.ELECTRON_DISABLE_SANDBOX) throw new Error('Remove ELECTRON_DISABLE_SANDBOX before launching; Chromium sandbox remains enabled.');
  if (argv.some(value => value === '--no-sandbox' || value.startsWith('--no-sandbox='))) {
    throw new Error('Linux preview does not allow --no-sandbox. Fix the desktop sandbox environment instead.');
  }
  return requireDisplay ? linuxSession(env) : { backend: 'x11' };
}

function desktopExec(args) {
  if (!Array.isArray(args) || !args.length) throw new Error('Missing desktop command');
  // Desktop-entry escaping is distinct from shell quoting. The desktop parser
  // removes one layer of backslash escaping before parsing the quoted argv.
  return args.map(value => {
    const text = String(value);
    if (/[\r\n\0]/.test(text)) throw new Error('Desktop entry paths cannot contain line breaks');
    return '"' + text.replace(/\\/g, '\\\\\\\\').replace(/(["`$])/g, '\\\\$1').replace(/%/g, '%%') + '"';
  }).join(' ');
}

function retryDelay(failures) { return failures >= 5 ? null : Math.min(8000, 500 * 2 ** Math.max(0, failures - 1)); }
module.exports = { linuxSession, assertLinuxRuntime, desktopExec, retryDelay };
