import { constants, open } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const maxBytes = 256 * 1024;
const maxFolders = 33;

function workspaceFolders(source, directory) {
  const withoutComments = source.replace(/^\uFEFF/, '').replace(
    /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : ' '
  );
  let data;
  try {
    data = JSON.parse(withoutComments.replace(/"(?:\\[\s\S]|[^"\\])*"|,(?=\s*[}\]])/g,
      token => token === ',' ? '' : token));
  } catch {
    throw Error('This workspace file contains invalid JSON.');
  }
  if (!Array.isArray(data?.folders) || !data.folders.length) {
    throw Error('This workspace file has no folders.');
  }
  const paths = new Set();
  for (const folder of data.folders) {
    let path = folder?.path;
    if (typeof path !== 'string' && typeof folder?.uri === 'string') {
      try { path = fileURLToPath(folder.uri); } catch {}
    }
    if (typeof path !== 'string' || !path.trim() || /[\0\r\n]|^[a-z][\w+.-]*:\/\/|^[a-z]:[\\/]/i.test(path)) {
      throw Error('This workspace contains an invalid or remote folder. Choose a workspace with local folders.');
    }
    paths.add(resolve(directory, path));
  }
  const folders = [...paths];
  if (folders.length > maxFolders || folders.slice(1).join('\n').length > 32768) {
    throw Error('Choose a workspace with up to 33 folders and shorter paths.');
  }
  return folders;
}

export async function readWorkspaceFolders(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || extname(path).toLowerCase() !== '.code-workspace') {
    throw Error('Choose a VS Code .code-workspace file.');
  }
  let file;
  let source;
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat();
    if (!info.isFile() || info.size > maxBytes) throw Error();
    const buffer = Buffer.alloc(maxBytes + 1);
    let count = 0;
    while (count < buffer.length) {
      const {bytesRead} = await file.read(buffer, count, buffer.length - count, null);
      if (!bytesRead) break;
      count += bytesRead;
    }
    if (count > maxBytes) throw Error();
    source = buffer.toString('utf8', 0, count);
  } catch {
    throw Error('Could not read the selected workspace file. Choose a regular file no larger than 256 KiB.');
  } finally {
    await file?.close();
  }
  return workspaceFolders(source, dirname(path));
}
