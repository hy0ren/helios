"""Bridge an ordinary pair of streams to the user's project PTY."""

import ctypes
import errno
import fcntl
import os
import select
import signal
import struct
import sys
import termios
import time


stopping = False
process_list = ctypes.CDLL("/usr/lib/libproc.dylib").proc_listallpids
process_list.argtypes = [ctypes.c_void_p, ctypes.c_int]
process_list.restype = ctypes.c_int


def stop(_number, _frame):
    global stopping
    stopping = True


def session_processes(session):
    # Interactive zsh creates separate process groups for jobs in this session.
    size = max(256, process_list(None, 0) + 64)
    pids = (ctypes.c_int * size)()
    count = process_list(pids, ctypes.sizeof(pids))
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
    os.execve("/bin/zsh", ["zsh", "-f", "-i"], os.environ)
if action:
    os.close(4)

result = None
control = b""
pending_input = b""
pending_output = b""
shell_ended = False
buffer_limit = 65536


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
                if len(control) > 64:
                    control = b""
            elif fd == 0:
                pending_input += data
            else:
                pending_output += data
        if stopping:
            break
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
    os.close(master)
    for number in [signal.SIGHUP, signal.SIGTERM, signal.SIGKILL]:
        for candidate in session_processes(pid):
            try:
                if os.getsid(candidate) == pid:
                    os.kill(candidate, number)
            except OSError:
                pass
        for _ in range(10):
            if result is None:
                ended, status = os.waitpid(pid, os.WNOHANG)
                if ended:
                    result = os.waitstatus_to_exitcode(status)
            if result is not None and not session_processes(pid):
                break
            time.sleep(0.02)
        if result is not None and not session_processes(pid):
            break
    if result is None:
        _, status = os.waitpid(pid, 0)
        result = os.waitstatus_to_exitcode(status)

raise SystemExit(result if result >= 0 else 128 - result)
