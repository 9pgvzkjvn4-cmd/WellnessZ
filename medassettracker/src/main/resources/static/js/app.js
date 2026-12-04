// MedAssetTracker - small progressive enhancements (no inline scripts: strict CSP)
document.addEventListener('DOMContentLoaded', () => {
  // confirm destructive or signed actions
  document.querySelectorAll('form[data-confirm]').forEach(f => f.addEventListener('submit', e => {
    if (!window.confirm(f.dataset.confirm)) { e.preventDefault(); }
  }));
  // select-all checkbox for label printing
  const all = document.getElementById('select-all');
  if (all) { all.addEventListener('change', () => document.querySelectorAll('input[name=ids]').forEach(c => { c.checked = all.checked; })); }
  // print button
  document.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', () => window.print()));
  // auto-submit filters
  document.querySelectorAll('[data-autosubmit]').forEach(el => el.addEventListener('change', () => el.form.submit()));
  // room options follow selected site
  const site = document.querySelector('select[data-rooms-for]');
  if (site) {
    const room = document.getElementById(site.dataset.roomsFor);
    const sync = () => {
      Array.from(room.options).forEach(o => { o.hidden = o.dataset.site && o.dataset.site !== site.value; });
      if (room.selectedOptions[0] && room.selectedOptions[0].hidden) { room.value = ''; }
    };
    site.addEventListener('change', sync); sync();
  }
});
