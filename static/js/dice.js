const messages = JSON.parse(document.getElementById("messages").textContent);
function translate(key, values = {}) {
  return messages[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

const form = document.querySelector(".controls");
const fields = form.elements;
const choices = document.querySelectorAll(".quick button");

const tray = document.querySelector(".tray");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const count = fields.dice_count;
const bonus = fields.modifier;

function signed(value) {
  return value > 0 ? "+" + value : String(value);
}
const summary = form.querySelector(".summary");

function parseDice() {
  const match = fields.expression.value.trim().match(/^([1-9][0-9]?)?d([0-9]{1,3})([+-][0-9]*)?$/i);
  return match && { count: Number(match[1] || 1), sides: Number(match[2]), modifier: match[3] || "" };
}

function syncSelection() {
  const dice = parseDice();
  let active;
  for (const choice of choices) {
    const selected = Boolean(dice && choice.dataset.dice === "d" + dice.sides);
    if (selected) active = choice;
    choice.setAttribute("aria-pressed", String(selected));
  }
  if (dice && count.valueAsNumber !== dice.count) count.value = dice.count;
  updateSummary();
  return active;
}

const modeHint = document.getElementById("mode-hint");

function syncModes(dice) {
  const allowed = dice?.count === 1 && count.valueAsNumber === 1 &&
    document.querySelector('.quick [aria-pressed="true"]') !== null;
  if (!allowed) fields.mode.value = "normal";
  for (const radio of fields.mode) {
    if (radio.value !== "normal") radio.disabled = !allowed;
  }
  modeHint.hidden = allowed;
}

function updateSummary() {
  for (const input of [count, fields.repeat_count]) {
    const [minus, plus] = input.parentElement.querySelectorAll("button");
    minus.disabled = input.valueAsNumber <= Number(input.min);
    plus.disabled = input.valueAsNumber >= Number(input.max);
  }
  const dice = parseDice();
  syncModes(dice);
  const adjustment = fields.modifier.value.trim();
  const value = Number(adjustment);
  bonus.classList.toggle("positive", value > 0);
  bonus.classList.toggle("negative", value < 0);
  bonus.previousElementSibling.disabled = value <= -9999;
  bonus.nextElementSibling.disabled = value >= 9999;
  const repeat = fields.repeat_count.valueAsNumber;
  const mode = fields.mode.value;
  const valid = dice && document.querySelector('.quick [aria-pressed="true"]') &&
    count.validity.valid && fields.repeat_count.validity.valid &&
    (!adjustment || /^[+-]?[0-9]{1,4}$/.test(adjustment));
  summary.hidden = !valid;
  if (!valid) return;

  const modifier = Number(adjustment);
  const suffix = modifier > 0 ? "+" + modifier : modifier || "";
  const rolls = translate(repeat === 1 ? "roll.one" : "roll.many", {count: repeat});
  summary.querySelector("strong").textContent = `${dice.count}d${dice.sides}${suffix} × ${rolls}`;
  const description = summary.querySelector("span");
  description.hidden = mode === "normal";
  if (!description.hidden) {
    description.textContent = translate("summary." + mode, {sides: dice.sides});
  }
}

function withModifier(base) {
  const value = fields.modifier.value.trim();
  if (!/^[+-]?[0-9]*$/.test(value) || Number(value) === 0) return base;
  return base + (/^[0-9]/.test(value) ? "+" : "") + value;
}

function setDice(type) {
  const n = count.validity.valid ? count.valueAsNumber : 1;
  fields.expression.value = withModifier((n === 1 ? "" : String(n)) + type);
  showSelection();
}

for (const input of form.querySelectorAll(".stepper input")) {
  input.addEventListener("dblclick", () => {
    input.value = input.parentElement.dataset.reset;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.select();
  });
}

for (const button of form.querySelectorAll("[data-step]")) {
  button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");
    if (input === bonus) {
      const next = (Number(bonus.value) || 0) + Number(button.dataset.step);
      bonus.value = signed(Math.max(-9999, Math.min(9999, next)));
    } else if (button.dataset.step === "1") input.stepUp();
    else input.stepDown();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

count.addEventListener("input", () => {
  const dice = parseDice();
  if (count.validity.valid && dice) setDice("d" + dice.sides);
  else updateSummary();
});
form.addEventListener("input", updateSummary);

function showSelection() {
  const choice = syncSelection();
  stopAnimation?.();
  if (!choice) {
    tray.textContent = translate("empty");
    return;
  }

  const preview = choice.querySelector("svg").cloneNode(true);
  preview.classList.add("preview-die");
  tray.replaceChildren(preview, choice.dataset.dice);
}

fields.expression.addEventListener("input", () => {
  const dice = parseDice();
  if (dice) bonus.value = dice.modifier || "0";
  showSelection();
});

function syncModifier() {
  if (!parseDice()) return;
  const base = fields.expression.value.trim().replace(/[+-][0-9]*$/, "");
  fields.expression.value = withModifier(base);
}

bonus.addEventListener("input", syncModifier);
bonus.addEventListener("focus", () => bonus.select());
bonus.addEventListener("blur", () => {
  if (bonus.validity.valid) {
    bonus.value = signed(Number(bonus.value));
    syncModifier();
    updateSummary();
  }
});
// Use a fresh GET even on validation pages, where reloading would repeat a POST.
const draftKey = "dice.languageDraft";
document.getElementById("language").addEventListener("change", event => {
  const language = event.target.value;
  document.cookie = `language=${language}; Path=/; Max-Age=${language ? 31536000 : 0}; SameSite=Lax`;
  const url = new URL(location.href);
  if (!tray.querySelector(".result")) url.searchParams.delete("result");
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({
      expression: fields.expression.value, modifier: bonus.value,
      repeat: fields.repeat_count.value, mode: fields.mode.value,
      error: document.querySelector(".error")?.dataset.key,
    }));
  } catch {
    // Language selection still works without tab storage.
  }
  location.replace(url.href);
});

function restoreDraft() {
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem(draftKey));
    sessionStorage.removeItem(draftKey);
  } catch {
    return;
  }
  if (!draft) return;
  fields.expression.value = draft.expression;
  bonus.value = draft.modifier;
  fields.repeat_count.value = draft.repeat;
  fields.mode.value = draft.mode;
  if (draft.error && messages[draft.error]) {
    const error = document.createElement("p");
    error.className = "error";
    error.dataset.key = draft.error;
    error.setAttribute("role", "alert");
    error.textContent = translate(draft.error);
    form.after(error);
  }
}

syncModifier();
restoreDraft();
window.addEventListener("pageshow", syncSelection);
syncSelection();

for (const button of document.querySelectorAll("[data-dice]")) {
  button.addEventListener("click", () => {
    const { dice, modifier, mode } = button.dataset;
    if (mode === undefined) {
      setDice(dice);
    } else {
      bonus.value = modifier || "0";
      fields.expression.value = withModifier(dice);
      fields.mode.value = mode;
      fields.repeat_count.value = button.dataset.repeatCount;
      showSelection();
      fields.expression.focus();
    }
    document.querySelector(".error")?.remove();

  });
}

const pendingRoll = "dice.pendingRoll";

const skipKey = "dice.skipAnimation";
const skip = fields.skip_animation;
const settingsSkip = document.getElementById("settings-skip");
let stopAnimation;

for (const button of document.querySelectorAll("nav [aria-controls]")) {
  button.addEventListener("click", () => {
    settingsSkip.checked = skip.checked;
    document.getElementById(button.getAttribute("aria-controls")).showModal();
  });
}

for (const toggle of [skip, settingsSkip]) {
  toggle.addEventListener("change", () => {
    skip.checked = settingsSkip.checked = toggle.checked;
    if (skip.checked) stopAnimation?.();
    try {
      sessionStorage.setItem(skipKey, skip.checked ? "1" : "0");
    } catch {
      // Keep both switches usable when storage is unavailable.
    }
  });
}

async function playResult() {
  const stage = tray.querySelector(".stage");
  try {
    const pending = sessionStorage.getItem(pendingRoll);
    sessionStorage.removeItem(pendingRoll);
    skip.checked = sessionStorage.getItem(skipKey) === "1";
    if (!pending || !stage || skip.checked || reduceMotion.matches) return;
    stage.classList.add("rolling");
    const data = JSON.parse(document.getElementById("roll-data").textContent);
    const { play } = await import("./dice-3d.js");
    if (stage.isConnected && !reduceMotion.matches && !skip.checked) {
      stopAnimation = play(stage, data, index => translate("round", {count: index}));
    } else {
      stage.classList.remove("rolling");
    }
  } catch {
    stage?.remove();
  }
}

playResult();
reduceMotion.addEventListener("change", () => {
  if (reduceMotion.matches) stopAnimation?.();
});
form.addEventListener("submit", () => {
  try {
    sessionStorage.removeItem(pendingRoll);
    if (!skip.checked && !reduceMotion.matches) sessionStorage.setItem(pendingRoll, "1");
  } catch {
    // The server-rendered result remains available without storage.
  }
});
