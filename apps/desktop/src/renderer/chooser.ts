export {};
const grid = document.getElementById("grid") as HTMLUListElement;
const cancelBtn = document.getElementById("cancel") as HTMLButtonElement;
const api = window.chooserApi;

api.onList((payload) => {
  const { displays, thumbnails } = payload;
  grid.innerHTML = "";
  displays.forEach((d, idx) => {
    const card = document.createElement("li");
    card.className = "card";

    // Decorative: the button below names the display.
    const thumb = document.createElement("div");
    thumb.className = "thumb";
    thumb.setAttribute("aria-hidden", "true");
    thumb.style.backgroundImage = `url(${thumbnails[idx] ?? ""})`;

    const label = document.createElement("div");
    label.className = "label";
    label.textContent = `${idx + 1}: ${d.name}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Select";
    btn.setAttribute("aria-label", `Select display ${idx + 1}: ${d.name}`);
    btn.addEventListener("click", () => api.choose(idx));

    card.appendChild(thumb);
    card.appendChild(label);
    card.appendChild(btn);
    grid.appendChild(card);
  });
  // Keyboard users land on the first display rather than the document.
  grid.querySelector("button")?.focus();
});

cancelBtn.addEventListener("click", () => api.cancel());

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") api.cancel();
});
