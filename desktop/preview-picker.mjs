// Serialized into an isolated world. This code has no Helios bridge or page-supplied arguments.
export function pickPreviewElement() {
  return new Promise(resolve=>{
    const listeners = new AbortController();
    const outline = document.createElement('div');
    outline.setAttribute('aria-hidden','true');
    Object.assign(outline.style,{position:'fixed',pointerEvents:'none',zIndex:'2147483647',
      border:'2px solid #619eff',boxSizing:'border-box',display:'none'});
    document.documentElement.append(outline);
    const options = {capture:true,signal:listeners.signal};
    function finish(value) {
      clearTimeout(timeout);
      listeners.abort();
      outline.remove();
      delete globalThis.cancelHeliosPick;
      resolve(value);
    }
    const timeout = setTimeout(()=>finish(null),45_000);
    globalThis.cancelHeliosPick = ()=>finish(null);
    const hit = event => document.elementFromPoint(event.clientX,event.clientY);
    function selector(target) {
      const parts = [];
      for (let element=target; element && parts.length<5; element=element.parentElement) {
        const tag = element.localName;
        if (!/^[a-z][a-z0-9-]{0,39}$/.test(tag)) break;
        const id = element.id;
        if (/^[a-zA-Z_][a-zA-Z0-9_-]{0,39}$/.test(id)) { parts.unshift(tag+'#'+id); break; }
        let index = 1;
        for (let sibling=element.previousElementSibling; sibling; sibling=sibling.previousElementSibling) {
          if (sibling.localName===tag) index++;
        }
        parts.unshift(element.parentElement ? `${tag}:nth-of-type(${index})` : tag);
      }
      return parts.join(' > ');
    }
    window.addEventListener('pointermove',event=>{
      if (!event.isTrusted) return;
      const rect = hit(event)?.getBoundingClientRect();
      outline.style.display = rect ? 'block' : 'none';
      if (rect) Object.assign(outline.style,{left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px'});
    },options);
    function suppress(event) { event.preventDefault(); event.stopImmediatePropagation(); }
    for (const type of ['pointerdown','pointerup','mousedown','mouseup','auxclick','contextmenu']) {
      window.addEventListener(type,suppress,options);
    }
    window.addEventListener('click',event=>{
      suppress(event);
      if (event.isTrusted && event.button===0) finish(selector(hit(event)) || null);
    },options);
    window.addEventListener('keydown',event=>{
      if (event.isTrusted && event.key==='Escape') { suppress(event); finish(null); }
    },options);
  });
}
