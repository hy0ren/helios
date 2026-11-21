import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const maxActions = 24, maxSize = 256 * 1024;
const idPattern = /^[0-9a-f-]{36}$/;
const nameValid = name => typeof name === 'string' && name.trim() === name && name.length > 0
  && name.length <= 60 && !/[\x00-\x1f\x7f-\x9f]/.test(name);
const commandValid = command => typeof command === 'string' && command.trim() && Buffer.byteLength(command) <= 4096
  && !/[\x00-\x08\x0a-\x1f\x7f-\x9f]/.test(command);

export function projectActions(userData) {
  const dir = join(userData, 'project-actions');
  const file = project => join(dir, createHash('sha256').update(project).digest('hex') + '.json');
  function read(project) {
    let fd;
    try { fd = openSync(file(project), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
    catch (e) {
      if (e.code === 'ENOENT') return [];
      throw Error('Could not open saved project actions');
    }
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > maxSize) throw Error('Invalid action file');
      const data = Buffer.alloc(maxSize + 1);
      let offset = 0, count;
      while (offset < data.length && (count = readSync(fd, data, offset, data.length - offset))) offset += count;
      if (offset > maxSize) throw Error('Invalid action file');
      const actions = JSON.parse(data.toString('utf8', 0, offset));
      if (!Array.isArray(actions) || actions.length > maxActions || actions.some(action => !action
        || typeof action.id !== 'string' || !idPattern.test(action.id) || !nameValid(action.name) || !commandValid(action.command))
        || new Set(actions.map(action => action.id)).size !== actions.length) throw Error('Invalid action file');
      return actions;
    } catch { throw Error('Could not read saved project actions'); }
    finally { closeSync(fd); }
  }
  function write(project, actions) {
    const path = file(project), temp = path + '.' + randomUUID();
    const contents = JSON.stringify(actions);
    if (Buffer.byteLength(contents) > maxSize) throw Error('Saved project actions exceed the storage limit');
    try {
      mkdirSync(dir, { mode:0o700, recursive:true });
      writeFileSync(temp, contents, { mode:0o600, flag:'wx' });
      renameSync(temp, path);
    } catch {
      try { rmSync(temp, { force:true }); } catch {}
      throw Error('Could not save project actions');
    }
    return actions;
  }
  return {
    read,
    save(project, {id, name, command} = {}) {
      if (!nameValid(name) || !commandValid(command)) throw Error('Enter a name and a single-line shell command up to 4 KiB');
      const actions = read(project), index = actions.findIndex(action => action.id === id);
      if (id !== undefined && index < 0) throw Error('This project action no longer exists');
      if (index < 0) {
        if (actions.length >= maxActions) throw Error('Remove a saved action before adding another');
        actions.push({id:randomUUID(), name, command});
      } else actions[index] = {id, name, command};
      return write(project, actions);
    },
    remove(project, id) {
      const actions = read(project), remaining = actions.filter(action => action.id !== id);
      return remaining.length === actions.length ? actions : write(project, remaining);
    },
  };
}
