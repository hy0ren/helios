export function nativeBounds(owner, rect) {
  if (!rect || !['x','y','width','height'].every(name => Number.isFinite(rect[name]))) return null;
  const [width, height] = owner.getContentSize(), zoom = owner.webContents.getZoomFactor();
  const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(value * zoom)));
  const x = clamp(rect.x,width), y = clamp(rect.y,height);
  return {x,y,width:clamp(rect.width,width-x),height:clamp(rect.height,height-y)};
}

// Untrusted pages: refuse every permission, device, screen capture, download and serial port.
export function lockSession(session) {
  session.setPermissionRequestHandler((_wc,_name,done)=>done(false));
  session.setPermissionCheckHandler(()=>false);
  session.setDevicePermissionHandler(()=>false);
  session.setDisplayMediaRequestHandler((_request,done)=>done({}));
  session.on('will-download',event=>event.preventDefault());
  for (const name of ['select-hid-device','select-usb-device']) {
    session.on(name,(event,_device,done)=>{event.preventDefault(); done();});
  }
  session.on('select-serial-port',(event,_ports,_wc,done)=>{event.preventDefault(); done('');});
}
