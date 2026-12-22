// Usage: <div data-daymark="https://your-server/ada/30min"></div> <script async src="https://your-server/embed.js"></script>
(() => {
  for (const el of document.querySelectorAll("[data-daymark]:not([data-daymark-ready])")) {
    const url = new URL(el.dataset.daymark, location.href);
    if (!/^https?:$/.test(url.protocol)) continue;
    el.dataset.daymarkReady = "";
    url.searchParams.set("embed", "1");
    const frame = document.createElement("iframe");
    frame.src = url.href;
    frame.title = "Book a time";
    frame.style.cssText = "width:100%;height:640px;border:0;display:block";
    addEventListener("message", (event) => {
      if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
      if (event.data?.type === "daymark:height") frame.style.height = `${Number(event.data.height) || 640}px`;
      if (event.data?.type === "daymark:booked") el.dispatchEvent(new CustomEvent("daymark:booked", { bubbles: true, detail: { start: event.data.start } }));
    });
    el.append(frame);
  }
})();
