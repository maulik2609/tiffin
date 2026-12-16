let deferredInstallPrompt = null;
const installButton = document.getElementById("installApp");
const installInstructions = document.getElementById("installInstructions");
const isInstalled = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

if (isInstalled) installButton?.classList.add("hidden");

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch(error => {
      console.error("Maitri app setup failed:", error);
    });
  });
}

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installButton?.classList.remove("hidden");
});

installButton?.addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice.outcome === "accepted") installButton.classList.add("hidden");
    return;
  }

  const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  installInstructions.textContent = isAppleMobile
    ? "On iPhone or iPad, open this page in Safari, tap Share, then choose Add to Home Screen."
    : "Open this page in Chrome or Edge, open the browser menu (⋮), then choose Install app or Add to Home screen.";
  installInstructions.classList.remove("hidden");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installButton?.classList.add("hidden");
  installInstructions?.classList.add("hidden");
});