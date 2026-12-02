(() => {
  'use strict';
  const form = document.querySelector('form'), picker = window.HeliosRemoteBrains;
  form.querySelector('.fields').innerHTML = picker.fields;
  form.querySelector('.startup-actions').prepend(form.querySelector('[data-remote-browser]'));
  const open = picker.bind(form);
  form.addEventListener('submit',event=>{event.preventDefault();void open();});
  window.heliosDesktop.onRemoteMenu(()=>form.elements.address.focus());
})();
