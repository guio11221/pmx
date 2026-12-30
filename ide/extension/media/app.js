// A página de um app. Quem a desenha é a extensão, em src/appPage.ts: aqui só se troca o que mudou e se avisa dos cliques.
const vscode = acquireVsCodeApi();
vscode.setState(state);
const main = document.querySelector("main");
const shown = new Map();

addEventListener("message", ({ data }) => {
  const ids = new Set(data.map(({ id }) => id));
  for (const id of shown.keys()) if (!ids.has(id)) put(id, "");
  for (const { id, html } of data) put(id, html);
});

function put(id, html) {
  if (shown.get(id) === html) return;
  shown.set(id, html);
  let section = document.getElementById(id);
  if (!section) {
    section = document.createElement("section");
    section.id = id;
    main.append(section);
  }
  const focused = section.contains(document.activeElement) ? document.activeElement.dataset : undefined;
  section.innerHTML = html;
  section.hidden = !html;
  if (focused) [...section.querySelectorAll("[data-act]")].find(({ dataset }) => dataset.act === focused.act && dataset.value === focused.value)?.focus();
}

addEventListener("click", ({ target }) => {
  const button = target.closest?.("[data-act]");
  if (button) vscode.postMessage({ act: button.dataset.act, value: button.dataset.value });
});

// Ao passar o mouse em um gráfico, mostra a medição mais próxima.
addEventListener("pointermove", ({ target, clientX }) => {
  const plot = target.closest?.(".plot");
  for (const old of document.querySelectorAll(".spot")) if (old.parentElement !== plot) old.remove();
  if (!plot) return;
  const { left, width } = plot.getBoundingClientRect();
  const at = ((clientX - left) / width) * 100;
  const [x, y, text] = JSON.parse(plot.dataset.tips).reduce((a, b) => (Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a));
  let spot = plot.querySelector(".spot");
  if (!spot) {
    spot = document.createElement("div");
    spot.className = "spot";
    spot.append(document.createElement("i"), document.createElement("span"));
    plot.append(spot);
  }
  spot.style.left = `${x}%`;
  spot.firstChild.style.top = `${y}%`;
  spot.lastChild.textContent = text;
  spot.classList.toggle("before", x > 50);
});

vscode.postMessage({ act: "ready", value: "" });
