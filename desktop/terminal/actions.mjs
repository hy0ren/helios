import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join } from 'node:path';

const maxActions = 24, maxSize = 256 * 1024;
const idPattern = /^[0-9a-f-]{36}$/;
const nameValid = name => typeof name === 'string' && name.trim() === name && name.length > 0
  && name.length <= 60 && !/[\x00-\x1f\x7f-\x9f]/.test(name);
const commandValid = command => typeof command === 'string' && command.trim() && Buffer.byteLength(command) <= 4096
  && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(command);
const sameAction = (a,b) => a.name === b.name && a.command === b.command;
const triggers = ['runOnSettle','runOnWorktreeCreate'];
function validSavedTrigger(action, trigger) {
  const since = action[trigger+'Since'];
  return action[trigger] === true ? Number.isSafeInteger(since) && since >= 0
    : action[trigger] === undefined && since === undefined;
}

export async function readT3Actions(checkout) {
  const path = join(checkout,'t3.json');
  let file;
  try {
    if (await realpath(path) !== path) throw Error('Open a regular t3.json in the current checkout');
    file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat(), current = await lstat(path);
    if (!info.isFile() || info.nlink !== 1 || info.ino !== current.ino || info.dev !== current.dev || await realpath(path) !== path) {
      throw Error('Open a regular t3.json in the current checkout');
    }
    if (info.size > maxSize) throw Error('t3.json exceeds 256 KiB');
    const data = Buffer.alloc(maxSize+1);
    let length = 0;
    while (length < data.length) {
      const {bytesRead} = await file.read(data,length,data.length-length,null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > maxSize) throw Error('t3.json exceeds 256 KiB');
    const final = await file.stat();
    if (final.mtimeMs !== info.mtimeMs || final.size !== info.size || length !== info.size) {
      throw Error('t3.json changed while reading it. Open the import preview again.');
    }
    let config;
    try { config = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,length))); }
    catch { throw Error('t3.json contains invalid JSON'); }
    if (!Array.isArray(config?.scripts)) throw Error('t3.json has no scripts list');
    const candidates = [];
    for (const script of config.scripts) {
      if (candidates.length >= 128) break;
      const name = typeof script?.name === 'string' && script.name.trim();
      const command = typeof script?.command === 'string' && script.command.replace(/\r\n?/g,'\n');
      if (nameValid(name) && commandValid(command) && !candidates.some(saved=>sameAction(saved,{name,command}))) {
        candidates.push({name,command,...(script.stopOnSettle === true ? {stopOnSettle:true} : {}),
          ...(script.runOnSettle === true ? {runOnSettle:true} : {}),
          ...(script.runOnWorktreeCreate === true ? {runOnWorktreeCreate:true} : {})});
      }
    }
    return {candidates,skipped:config.scripts.length-candidates.length};
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('No t3.json in the current checkout');
    if (error.code) throw Error('Could not read t3.json in the current checkout');
    throw error;
  } finally { await file?.close(); }
}

export function projectActions(userData, now = Date.now) {
  const dir = join(userData, 'project-actions');
  function checkDirectory() {
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
      throw Error('The project actions folder is not private');
    }
  }
  const file = project => join(dir, createHash('sha256').update(project).digest('hex') + '.json');
  const backgroundFile = project => file(project) + '.background';
  function readFile(path, missing) {
    let fd;
    try {
      checkDirectory();
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (e) {
      if (e.code === 'ENOENT') return missing;
      throw Error('Could not open saved project actions');
    }
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || info.size > maxSize) throw Error('Invalid action file');
      const data = Buffer.alloc(maxSize + 1);
      let offset = 0, count;
      while (offset < data.length && (count = readSync(fd, data, offset, data.length - offset))) offset += count;
      if (offset > maxSize) throw Error('Invalid action file');
      return JSON.parse(data.toString('utf8', 0, offset));
    } catch { throw Error('Could not read saved project actions'); }
    finally { closeSync(fd); }
  }
  function read(project) {
      const actions = readFile(file(project), []);
      if (!Array.isArray(actions) || actions.length > maxActions || actions.some(action => !action
        || typeof action.id !== 'string' || !idPattern.test(action.id) || !nameValid(action.name) || !commandValid(action.command)
        || (action.stopOnSettle !== undefined && typeof action.stopOnSettle !== 'boolean')
        || !triggers.every(trigger=>validSavedTrigger(action,trigger)))
        || new Set(actions.map(action => action.id)).size !== actions.length) throw Error('Could not read saved project actions');
      return actions;
  }
  function writeFile(path, actions) {
    const temp = path + '.' + randomUUID();
    const contents = JSON.stringify(actions);
    if (Buffer.byteLength(contents) > maxSize) throw Error('Saved project actions exceed the storage limit');
    try {
      mkdirSync(dir, { mode:0o700, recursive:true });
      checkDirectory();
      writeFileSync(temp, contents, { mode:0o600, flag:'wx' });
      renameSync(temp, path);
    } catch {
      try { rmSync(temp, { force:true }); } catch {}
      throw Error('Could not save project actions');
    }
    return actions;
  }
  const write = (project, actions) => writeFile(file(project), actions);
  function background(project) {
    const setting = readFile(backgroundFile(project), null);
    if (setting !== null && (!setting || typeof setting !== 'object' || Array.isArray(setting)
      || Object.keys(setting).length !== 1 || !Number.isSafeInteger(setting.enabledAt) || setting.enabledAt < 0)) {
      throw Error('Could not read saved project actions');
    }
    return setting;
  }
  function savedAction(input, previous) {
    const {name,command,stopOnSettle} = input;
    const action = {
      id:previous?.id ?? randomUUID(), name, command,
      ...(stopOnSettle ? {stopOnSettle:true} : {}),
    };
    for (const trigger of triggers) {
      if (!input[trigger]) continue;
      const since = trigger+'Since';
      action[trigger] = true;
      action[since] = previous?.[trigger] && previous.command === command ? previous[since] : now();
    }
    return action;
  }
  return {
    read,
    background,
    setBackground(project, enabled) {
      if (typeof enabled !== 'boolean') throw Error('Background setting must be a boolean');
      const current = background(project);
      if (enabled === (current !== null)) return current;
      return writeFile(backgroundFile(project), enabled ? {enabledAt:now()} : null);
    },
    save(project, {id, name, command, stopOnSettle, runOnSettle, runOnWorktreeCreate} = {}) {
      if (stopOnSettle !== undefined && typeof stopOnSettle !== 'boolean') throw Error('Stop on settle must be a boolean');
      if (runOnSettle !== undefined && typeof runOnSettle !== 'boolean') throw Error('Run on settle must be a boolean');
      if (runOnWorktreeCreate !== undefined && typeof runOnWorktreeCreate !== 'boolean') throw Error('Run on worktree creation must be a boolean');
      if (!nameValid(name) || !commandValid(command)) throw Error('Enter a name and a shell command up to 4 KiB');
      const actions = read(project), index = actions.findIndex(action => action.id === id);
      if (id !== undefined && index < 0) throw Error('This project action no longer exists');
      const saved=savedAction({name,command,stopOnSettle,runOnSettle,runOnWorktreeCreate},actions[index]);
      if (index < 0) {
        if (actions.length >= maxActions) throw Error('Remove a saved action before adding another');
        actions.push(saved);
      } else actions[index] = saved;
      return write(project, actions);
    },
    remove(project, id) {
      const actions = read(project), remaining = actions.filter(action => action.id !== id);
      return remaining.length === actions.length ? actions : write(project, remaining);
    },
    importActions(project, candidates) {
      const actions = read(project);
      const originalLength = actions.length;
      for (const candidate of candidates) {
        const {name,command,stopOnSettle} = candidate;
        if (!nameValid(name) || !commandValid(command) || (stopOnSettle !== undefined && typeof stopOnSettle !== 'boolean')
          || triggers.some(trigger=>candidate[trigger] !== undefined && typeof candidate[trigger] !== 'boolean')) throw Error('Invalid project action');
        if (!actions.some(action=>sameAction(action,candidate))) actions.push(savedAction(candidate));
      }
      if (actions.length > maxActions) throw Error('Choose fewer actions or remove a saved action first');
      return actions.length === originalLength ? actions : write(project,actions);
    },
  };
}
