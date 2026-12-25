"""Bridge an ordinary pair of streams to the user's project PTY."""

import ctypes
import errno
import fcntl
import os
from pathlib import Path
import select
import signal
import struct
import sys
import tempfile
import termios
import time


stopping = False
process_list = ctypes.CDLL("/usr/lib/libproc.dylib").proc_listallpids
process_list.argtypes = [ctypes.c_void_p, ctypes.c_int]
process_list.restype = ctypes.c_int


def stop(_number, _frame):
    global stopping
    stopping = True


def session_processes(session, strict=False):
    # Interactive zsh creates separate process groups for jobs in this session.
    size = max(256, process_list(None, 0) + 64)
    pids = (ctypes.c_int * size)()
    count = process_list(pids, ctypes.sizeof(pids))
    if strict and not 0 < count < size:
        return None
    found = []
    for candidate in pids[:count] if count > 0 else [session]:
        if candidate <= 0:
            continue
        try:
            if os.getsid(candidate) == session:
                found.append(candidate)
        except OSError:
            pass
    return found


signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGHUP, stop)
action = sys.argv[3:] == ["--action"]
sandbox = sys.argv[4] if len(sys.argv) == 5 and sys.argv[3] == "--sandbox-shell" else None
shell_override = os.environ.pop("HELIOS_TERMINAL_SHELL", "")
fish_features = os.environ.pop("fish_features", None)
custom_shell = shell_override if not action and sandbox is None else ""
if custom_shell and (not os.path.isabs(custom_shell) or any(c in custom_shell for c in "\r\n")
                     or not os.path.isfile(custom_shell) or not os.access(custom_shell, os.X_OK)):
    print("HELIOS_TERMINAL_SHELL must be an absolute path to an executable.", flush=True)
    sys.exit(1)
startup = None
settle_read = settle_write = None
if not action and sandbox is None and not custom_shell:
    startup = tempfile.TemporaryDirectory(prefix="helios-shell-")
    # This private startup file replaces the skipped user rc files. Only the active
    # line editor can read settlement requests, so a builtin running in zsh is safe.
    Path(startup.name, ".zshrc").write_text(r'''
unsetopt RCS
unset ZDOTDIR
typeset -gi _helios_settle_input=$HELIOS_SETTLE_FD
unset HELIOS_SETTLE_FD
if zmodload zsh/system zsh/datetime zsh/parameter &&
    sysopen -r -o cloexec -u _helios_settle_fd /dev/fd/$_helios_settle_input; then
    exec {_helios_settle_input}<&-
    _helios_settle_prompt() {
        local requested
        if ! read -ru "$1" requested; then
            zle -F "$1"
            return
        fi
        [[ $requested == <->.<-> && $CONTEXT == start && -z $BUFFER ]] || return 0
        (( ${+PENDING} && ${+KEYS_QUEUED_COUNT} && ! PENDING && ! KEYS_QUEUED_COUNT &&
            ! ZLE_RECURSIVE && ! ${#jobstates} && EPOCHREALTIME >= requested &&
            EPOCHREALTIME - requested < 0.25 )) || return 0
        builtin exec /usr/bin/true
    }
    zle -N _helios_settle_prompt
    zle -F -w $_helios_settle_fd _helios_settle_prompt
else
    exec {_helios_settle_input}<&-
fi
unset _helios_settle_input
''', encoding="utf-8")
    settle_read, settle_write = os.pipe()
pid, master = os.forkpty()
if pid == 0:
    os.close(3)
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    signal.signal(signal.SIGHUP, signal.SIG_DFL)
    if action:
        os.set_inheritable(4, True)
        # Keep the stored command out of process arguments and terminal echo.
        script = 'IFS= read -r -d "" helios_action <&4 || exit 1; exec 4<&-; eval "$helios_action"'
        os.execve("/bin/zsh", ["zsh", "-f", "-c", script], os.environ)
    if sandbox is not None:
        tty = os.ttyname(0)
        os.execve("/usr/bin/sandbox-exec", ["sandbox-exec", "-D", "HELIOS_PTY=" + tty, "-f", sandbox, "/bin/zsh", "-f", "-i"], os.environ)
    if custom_shell:
        env = dict(os.environ, SHELL=custom_shell)
        if "fish" in (os.path.basename(custom_shell), os.path.basename(os.path.realpath(custom_shell))):
            env["fish_features"] = "no-query-term" if fish_features is None else fish_features
        try:
            os.execve(custom_shell, [custom_shell, "-i"], env)
        except OSError as error:
            print("Could not start the configured shell: " + error.strerror, flush=True)
            os._exit(1)
    os.close(settle_write)
    os.set_inheritable(settle_read, True)
    env = dict(os.environ, ZDOTDIR=startup.name, HELIOS_SETTLE_FD=str(settle_read))
    os.execve("/bin/zsh", ["zsh", "-d", "-i"], env)
if action:
    os.close(4)
elif settle_read is not None:
    os.close(settle_read)
    os.set_blocking(settle_write, False)

result = None
control = b""
pending_input = b""
pending_output = b""
shell_ended = False
buffer_limit = 65536
last_input = float("-inf")


def resize(columns, rows):
    if 20 <= columns <= 160 and 4 <= rows <= 55:
        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, columns, 0, 0))


try:
    resize(int(sys.argv[1]), int(sys.argv[2]))
    for fd in (0, 1, 3, master):
        os.set_blocking(fd, False)
    while not stopping:
        readers = [3]
        writers = [1] if pending_output else []
        if not shell_ended:
            if len(pending_input) < buffer_limit:
                readers.append(0)
            if len(pending_output) < buffer_limit:
                readers.append(master)
            if pending_input:
                writers.append(master)
        elif not pending_output:
            break
        readable, writable, _ = select.select(readers, writers, [], 0.1)
        settle_requested = False
        for fd in readable:
            try:
                data = os.read(fd, 8192)
            except BlockingIOError:
                continue
            except OSError as error:
                if fd != master or error.errno != errno.EIO:
                    raise
                data = b""
            if not data:
                if fd == master:
                    shell_ended = True
                    continue
                stopping = True
                break
            if fd == 3:
                control += data
                while b"\n" in control:
                    command, control = control.split(b"\n", 1)
                    parts = command.split()
                    if len(parts) == 2 and all(part.isdigit() and len(part) <= 3 for part in parts):
                        resize(int(parts[0]), int(parts[1]))
                    elif command == b"settle":
                        settle_requested = True
                if len(control) > 64:
                    control = b""
            elif fd == 0:
                last_input = time.monotonic()
                pending_input += data
            else:
                pending_output += data
        if stopping:
            break
        if (settle_requested and settle_write is not None and not shell_ended and not pending_input
                and time.monotonic() - last_input > 0.25):
            try:
                if os.tcgetpgrp(master) == pid and session_processes(pid, strict=True) == [pid]:
                    os.write(settle_write, ("%.6f\n" % time.time()).encode("ascii"))
            except OSError:
                pass
        for fd in writable:
            try:
                if fd == 1:
                    pending_output = pending_output[os.write(fd, pending_output):]
                elif not shell_ended:
                    pending_input = pending_input[os.write(fd, pending_input):]
            except BlockingIOError:
                continue
            except OSError as error:
                if fd != master or error.errno != errno.EIO:
                    raise
                pending_input = b""
finally:
    if settle_write is not None:
        os.close(settle_write)
    os.close(master)
    for number in [signal.SIGHUP, signal.SIGTERM, signal.SIGKILL]:
        for candidate in session_processes(pid):
            try:
                if os.getsid(candidate) == pid:
                    os.kill(candidate, number)
            except OSError:
                pass
        # By the clock: short sleeps can run long on a busy Mac, and SIGKILL must still get its turn.
        grace = time.monotonic() + 0.2
        while True:
            if result is None:
                ended, status = os.waitpid(pid, os.WNOHANG)
                if ended:
                    result = os.waitstatus_to_exitcode(status)
            if (result is not None and not session_processes(pid)) or time.monotonic() >= grace:
                break
            time.sleep(0.02)
        if result is not None and not session_processes(pid):
            break
    if result is None:
        _, status = os.waitpid(pid, 0)
        result = os.waitstatus_to_exitcode(status)
    if startup is not None:
        startup.cleanup()

raise SystemExit(result if result >= 0 else 128 - result)
