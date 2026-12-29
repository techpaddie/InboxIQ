(function () {
  try {
    var theme = localStorage.getItem('inboxiq-theme') === 'dark' ? 'dark' : 'light';
    var root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    var color = document.querySelector('meta[name="theme-color"]');
    if (color) color.setAttribute('content', theme === 'dark' ? '#000000' : '#f4f7f6');
    var scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', theme);
  } catch (e) {}
})();
