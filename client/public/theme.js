// Runs before the page is drawn, so dark mode does not flash. A file of its own because the
// content security policy allows no scripts inside the page.
try {
  const t = localStorage.getItem('capms-theme');
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
} catch {
  // Storage is blocked: the light theme will do.
}
