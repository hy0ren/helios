(() => {
  'use strict';
  const H = window.Helios ??= {}; // the desktop terminal page loads this file without the app
  const dragType = 'application/x-helios-tab-order';

  // With onMove, the caller owns the order and the announcement: nothing here moves the tabs.
  H.bindTabOrder = (list, tabs, {onMove} = {}) => {
    const listeners = new AbortController();
    const options = {signal:listeners.signal};
    const status = document.createElement('span');
    status.className = 'sr-only';
    status.setAttribute('role','status');
    if (!onMove) list.after(status);
    const row = tab => tab.row || tab.button;
    const direction = () => getComputedStyle(list).direction==='rtl' ? -1 : 1;
    let dragged, marker;

    function mark(item, edge) {
      if (marker && marker!==item) delete marker.dataset.tabDrop;
      marker = item;
      if (marker) marker.dataset.tabDrop = edge;
    }
    function endDrag() {
      dragged = undefined;
      mark(null);
    }
    function move(tab, index) {
      const from = tabs.indexOf(tab);
      if (from<0 || index<0 || index>=tabs.length || index===from) return;
      if (onMove) return void onMove(tab,index,from);
      const focused = row(tab).contains(document.activeElement) ? document.activeElement : null;
      tabs.splice(from,1);
      tabs.splice(index,0,tab);
      list.insertBefore(row(tab),tabs[index+1] ? row(tabs[index+1]) : null);
      if (focused) focused.focus({preventScroll:true});
      tab.button.scrollIntoView({block:'nearest',inline:'nearest'});
      status.textContent=tab.button.textContent+' moved to position '+(index+1)+' of '+tabs.length;
    }
    function dropLocation(event) {
      if (!dragged || !event.dataTransfer?.types.includes(dragType)) return;
      const tab = tabs.find(tab=>row(tab).contains(event.target));
      if (!tab || tab===dragged) return;
      const rect = row(tab).getBoundingClientRect();
      const after = direction()*(event.clientX-(rect.left+rect.right)/2)>=0;
      return {tab,after};
    }
    list.addEventListener('dragstart', event => {
      const tab = tabs.find(tab=>tab.button===event.target);
      if (!tab?.button.draggable || !event.dataTransfer) return;
      dragged = tab;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dragType,'1');
    }, options);
    list.addEventListener('dragover', event => {
      const location = dropLocation(event);
      if (!location) { mark(null); return; }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      mark(row(location.tab),location.after ? 'after' : 'before');
    }, options);
    list.addEventListener('dragleave', event => {
      if (marker && !marker.contains(event.relatedTarget)) mark(null);
    }, options);
    list.addEventListener('drop', event => {
      const location = dropLocation(event), tab = dragged;
      endDrag();
      if (!location) return;
      event.preventDefault();
      const from = tabs.indexOf(tab), edge = tabs.indexOf(location.tab)+(location.after ? 1 : 0);
      move(tab,edge-(from<edge ? 1 : 0));
    }, options);
    list.addEventListener('dragend', endDrag, options);
    list.addEventListener('keydown', event => {
      if (!event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey ||
          !['ArrowLeft','ArrowRight'].includes(event.key)) return;
      const index = tabs.findIndex(tab=>tab.button===event.target);
      if (index<0) return;
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key==='ArrowRight' ? 1 : -1;
      move(tabs[index],index+delta*direction());
    }, {...options,capture:true});
    return {
      refresh() {
        if (dragged && !tabs.includes(dragged)) endDrag();
        for (const {button} of tabs) {
          button.draggable = tabs.length>1;
          if (button.draggable) button.setAttribute('aria-keyshortcuts','Alt+Shift+ArrowLeft Alt+Shift+ArrowRight');
          else button.removeAttribute('aria-keyshortcuts');
        }
      },
      dispose() { endDrag(); listeners.abort(); status.remove(); },
    };
  };
})();
