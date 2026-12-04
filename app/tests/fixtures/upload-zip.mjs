export function uploadZipFixture(paths) {
  const local = [], central = [];
  let offset = 0;
  for (const path of paths) {
    const name = Buffer.from(path);
    const file = Buffer.alloc(30 + name.length);
    file.writeUInt32LE(0x04034b50);
    file.writeUInt16LE(20,4);
    file.writeUInt16LE(0x800,6);
    file.writeUInt16LE(name.length,26);
    name.copy(file,30);
    const entry = Buffer.alloc(46 + name.length);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20,4);
    entry.writeUInt16LE(20,6);
    entry.writeUInt16LE(0x800,8);
    entry.writeUInt16LE(name.length,28);
    if (path.endsWith('/')) entry.writeUInt32LE(0x10,38);
    entry.writeUInt32LE(offset,42);
    name.copy(entry,46);
    local.push(file); central.push(entry);
    offset += file.length;
  }
  const table = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(paths.length,8);
  end.writeUInt16LE(paths.length,10);
  end.writeUInt32LE(table.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,table,end]);
}
