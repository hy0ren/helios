export function nativeBounds(owner, rect) {
  if (!rect || !['x','y','width','height'].every(name => Number.isFinite(rect[name]))) return null;
  const [width, height] = owner.getContentSize(), zoom = owner.webContents.getZoomFactor();
  const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(value * zoom)));
  const x = clamp(rect.x,width), y = clamp(rect.y,height);
  return {x,y,width:clamp(rect.width,width-x),height:clamp(rect.height,height-y)};
}
