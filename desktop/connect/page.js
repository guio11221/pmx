const form = document.querySelector("form");
const input = document.querySelector("#address");
const message = document.querySelector("#message");
const button = document.querySelector("button");

function fail(error) {
  message.textContent = error;
  message.className = "bad";
  input.setAttribute("aria-invalid", "true");
  input.select();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = "Conectando…";
  try {
    const error = await window.pmx.connect(input.value);
    if (error) fail(error);
  } finally {
    button.disabled = false;
    button.textContent = "Conectar";
  }
});

window.pmx.state().then(({ address, error }) => {
  if (address) input.value = address;
  if (error) fail(error);
});
