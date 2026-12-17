// Run before first paint. Only this preference may persist across tabs.
const themeKey = "pdf-redactor-theme";
const root = document.documentElement;
try {
  if (localStorage.getItem(themeKey) === "dark") root.dataset.theme = "dark";
} catch {
  // Storage can be unavailable for local files and private browsing.
}

document.addEventListener("DOMContentLoaded", () => {
  const toggles = document.querySelectorAll("[data-mode]");
  function updateButtons() {
    for (const button of toggles) {
      button.setAttribute("aria-pressed", button.dataset.mode === root.dataset.theme);
    }
  }
  updateButtons();
  for (const button of toggles) {
    button.addEventListener("click", () => {
      root.dataset.theme = button.dataset.mode;
      updateButtons();
      try {
        localStorage.setItem(themeKey, root.dataset.theme);
      } catch {
        // Keep this tab's choice even when it can't be saved.
      }
    });
  }
});
