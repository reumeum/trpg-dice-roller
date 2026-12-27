const form = document.querySelector(".controls");
const fields = form.elements;
const choices = document.querySelectorAll(".quick button");

const tray = document.querySelector(".tray");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function syncSelection() {
  const match = fields.expression.value.trim().match(/^(?:[1-9][0-9]?)?d([0-9]{1,3})$/i);
  let active;
  for (const choice of choices) {
    const selected = Boolean(match && choice.dataset.dice === "d" + Number(match[1]));
    if (selected) active = choice;
    choice.setAttribute("aria-pressed", String(selected));
  }
  return active;
}

function showSelection() {
  const choice = syncSelection();
  tray.classList.remove("rolling");
  if (!choice) {
    tray.textContent = "주사위를 골라 굴려보세요.";
    return;
  }

  const preview = choice.querySelector("svg").cloneNode(true);
  preview.classList.add("preview-die");
  tray.replaceChildren(preview, choice.dataset.dice);
}

fields.expression.addEventListener("input", showSelection);
window.addEventListener("pageshow", syncSelection);
syncSelection();

for (const button of document.querySelectorAll("[data-dice]")) {
  button.addEventListener("click", () => {
    const { dice, modifier, mode } = button.dataset;
    fields.expression.value = dice;
    if (mode !== undefined) {
      fields.modifier.value = modifier;
      fields.mode.value = mode;
    }
    document.querySelector(".error")?.remove();
    showSelection();
    if (mode !== undefined) fields.expression.focus();
  });
}

const pendingRoll = "dice.pendingRoll";

// Consume the flag even on validation errors. Storage may be disabled.
try {
  const pending = sessionStorage.getItem(pendingRoll);
  sessionStorage.removeItem(pendingRoll);
  const die = document.querySelector(".rolling-die");
  if (pending && die && !reduceMotion.matches) {
    tray.classList.add("rolling");
    die.addEventListener("animationend", () => tray.classList.remove("rolling"));
  }
} catch {
  // The server-rendered result is visible by default.
}

form.addEventListener("submit", () => {
  try {
    sessionStorage.setItem(pendingRoll, "1");
  } catch {
    // Continue with a normal form submission.
  }
});
