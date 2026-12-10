import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Use an open parent descriptor and macOS exclusive rename so Git never replaces a
// destination that appeared while the temporary directory was being built.
const folderTransaction=String.raw`
import ctypes, fcntl, os, stat, sys
mode, parent, dev, inode, scratch, name, source, scratch_dev, scratch_inode = sys.argv[1:]
parent_fd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
try:
    info = os.fstat(parent_fd)
    physical = fcntl.fcntl(parent_fd, fcntl.F_GETPATH, b'\0' * 1024).split(b'\0', 1)[0]
    if (str(info.st_dev), str(info.st_ino)) != (dev, inode) or physical != os.fsencode(parent):
        raise ValueError('Parent folder changed')
    if mode == 'prepare':
        os.mkdir(scratch, mode=0o700, dir_fd=parent_fd)
    else:
        scratch_fd = os.open(scratch, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
        try:
            staging = os.fstat(scratch_fd)
            if (str(staging.st_dev), str(staging.st_ino)) != (scratch_dev, scratch_inode):
                raise ValueError('Staging folder changed')
            source_fd, leaf = scratch_fd, source
            if source == 'checkout/.git':
                source_fd = os.open('checkout', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=scratch_fd)
                leaf = '.git'
            try:
                item = os.stat(leaf, dir_fd=source_fd, follow_symlinks=False)
                if not stat.S_ISDIR(item.st_mode):
                    raise ValueError('Source is not a directory')
                rename = ctypes.CDLL(None, use_errno=True).renameatx_np
                rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
                rename_exclusive = 4
                if rename(source_fd, os.fsencode(leaf), parent_fd, os.fsencode(name), rename_exclusive) != 0:
                    raise OSError(ctypes.get_errno(), 'Cannot install directory')
            finally:
                if source_fd != scratch_fd:
                    os.close(source_fd)
        finally:
            os.close(scratch_fd)
finally:
    os.close(parent_fd)
`;

export async function installGitDirectory({ developer, parent, identity, name, entry, build, beforePublish }: {
  developer: string; parent: string; identity: readonly [string, string];
  name: string; entry: 'checkout' | 'checkout/.git'; build: (checkout: string) => Promise<void>; beforePublish?:()=>void;
}) {
  const scratchName = '.helios-git-' + randomUUID(), scratch = join(parent, scratchName), checkout = join(scratch, 'checkout');
  const transaction = (mode: 'prepare' | 'publish', dev = '', ino = '') =>
    exec(join(developer, 'usr/bin/python3'), ['-I', '-B', '-c', folderTransaction, mode, parent, ...identity, scratchName, name, entry, dev, ino],
      {env:{PATH:'/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C'},timeout:8000,maxBuffer:8192});
  await transaction('prepare').catch(() => { throw Error('Could not prepare a temporary Git directory'); });
  const staging = await lstat(scratch,{bigint:true});
  try {
    if (!staging.isDirectory() || await realpath(scratch)!==scratch) throw Error('The parent folder changed');
    await build(checkout);
    const source = join(scratch,entry);
    if (!(await lstat(source).catch(()=>null))?.isDirectory() || await realpath(source)!==source) throw Error('Git did not create a usable directory');
    beforePublish?.();
    await transaction('publish',String(staging.dev),String(staging.ino)).catch(() => {
      throw Error('Could not install the Git directory. Check that the destination is still available.');
    });
  } finally {
    const current = await lstat(scratch,{bigint:true}).catch(()=>null);
    if (current?.dev===staging.dev && current.ino===staging.ino && await realpath(scratch).catch(()=>null)===scratch) {
      await rm(scratch,{recursive:true,force:true}).catch(()=>{});
    }
  }
}
