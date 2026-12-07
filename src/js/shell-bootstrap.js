// Runs in <head>: apply the saved sidebar width before the first paint, so the content never jumps.
(() => {
  let pinned = false;
  try { pinned = localStorage.getItem('sidebar-pinned') === 'true'; } catch (_) { /* storage disabled: default width */ }
  document.documentElement.dataset.sidebarPinned = String(pinned);
})();
