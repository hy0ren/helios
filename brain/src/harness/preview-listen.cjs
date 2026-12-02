// Route Node HTTP servers through a Brain-owned reverse broker, without opening TCP.
const http = require('node:http');
const net = require('node:net');
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { randomInt } = require('node:crypto');

const broker = process.env.HELIOS_PREVIEW_SOCKET;
const capability = process.env.HELIOS_PREVIEW_CAPABILITY;
if (broker && capability && /^[A-Za-z0-9_-]{20,256}$/.test(capability) && process.env.TMPDIR) {
  const originalListen = http.Server.prototype.listen;
  const originalAddress = http.Server.prototype.address;
  const originalClose = http.Server.prototype.close;
  const servers = new WeakMap();

  function stop(state) {
    if (state.closed) return;
    state.closed=true;
    for (const timer of state.timers) clearTimeout(timer);
    for (const socket of state.idle) socket.destroy();
  }
  function cleanup(server,state) {
    stop(state);
    if (servers.get(server) === state) servers.delete(server);
    try { rmSync(state.dir,{recursive:true,force:true}); } catch {}
  }
  http.Server.prototype.close = function (...args) {
    const state=servers.get(this);
    if (state) stop(state);
    return originalClose.apply(this,args);
  };

  http.Server.prototype.address = function () {
    const state = servers.get(this);
    const actual = originalAddress.call(this);
    return state && typeof actual === 'string' ? {address:'127.0.0.1',family:'IPv4',port:state.port} : actual;
  };

  http.Server.prototype.listen = function (...args) {
    const first = args[0];
    const options = first && typeof first === 'object' ? first : null;
    const requested = options && options.fd === undefined && options.path === undefined ? options.port : first;
    if (!Number.isInteger(requested) || requested < 0 || requested > 65535 || requested === 4100 || servers.has(this)) {
      return originalListen.apply(this,args);
    }
    const port = requested || randomInt(49152,65536);
    const dir = mkdtempSync(join(process.env.TMPDIR,'helios-preview-'));
    const state = {port,dir,closed:false,idle:new Set(),timers:new Set()};
    const server = this;
    servers.set(server,state);

    function fill() {
      if (state.closed || !server.listening) return;
      const socket = net.createConnection(broker);
      state.idle.add(socket);
      let activated = false;
      socket.once('connect',()=>socket.write(port+':'+capability+'\n'));
      socket.once('data',chunk=>{
        if (state.closed) return socket.destroy();
        activated = true;
        state.idle.delete(socket);
        socket.pause();
        socket.unshift(chunk);
        server.emit('connection',socket);
        socket.resume();
        fill();
      });
      socket.on('error',()=>{});
      socket.once('close',()=>{
        state.idle.delete(socket);
        if (activated || state.closed) return;
        const timer = setTimeout(()=>{ state.timers.delete(timer); fill(); },500);
        timer.unref();
        state.timers.add(timer);
      });
    }
    const listening=()=>{ server.removeListener('error',bindError); for (let i=0;i<4;i++) fill(); };
    const closed=()=>cleanup(server,state);
    const bindError=error=>{
      server.removeListener('listening',listening);
      server.removeListener('close',closed);
      cleanup(server,state);
      if (server.listenerCount('error')===0) throw error;
    };
    server.once('error',bindError);
    server.once('listening',listening);
    server.once('close',closed);
    const backlog = options ? options.backlog : args.slice(1).find(value=>typeof value==='number');
    const callback = args.at(-1);
    const local = {path:join(dir,'server.sock'),...(backlog === undefined ? {} : {backlog}),
      ...(options?.signal ? {signal:options.signal} : {})};
    try {
      return typeof callback === 'function' ? originalListen.call(server,local,callback) : originalListen.call(server,local);
    } catch (error) {
      server.removeListener('error',bindError);
      server.removeListener('listening',listening);
      server.removeListener('close',closed);
      cleanup(server,state);
      throw error;
    }
  };
}
