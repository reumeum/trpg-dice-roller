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
const draftKey = "dice.languageDraft";
document.getElementById("language").addEventListener("change", event => {
  const language = event.target.value;
  document.cookie = `language=${language}; Path=/; Max-Age=${language ? 31536000 : 0}; SameSite=Lax`;
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({
      expression: fields.expression.value, modifier: bonus.value,
      repeat: fields.repeat_count.value, mode: fields.mode.value,
      showResult: Boolean(tray.querySelector(".result")),
      error: document.querySelector(".error")?.dataset.key,
    }));
  } catch {
    // Language selection still works without tab storage.
  }
  location.replace(location.pathname);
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
  if (draft.error && messages[draft.error]) showError(draft.error);
  return draft;
}

for (const button of choices) {
  button.addEventListener("click", () => {
    setDice(button.dataset.dice);
    document.querySelector(".error")?.remove();
  });
}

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

try {
  settingsSkip.checked = skip.checked = sessionStorage.getItem(skipKey) === "1";
} catch {
  // The switches still work for the lifetime of this page.
}

async function playResult(data) {
  const stage = tray.querySelector(".stage");
  if (skip.checked || reduceMotion.matches) return;
  try {
    stage.classList.add("rolling");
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

reduceMotion.addEventListener("change", () => {
  if (reduceMotion.matches) stopAnimation?.();
});

const historyKey = "dice.history.v1";
const historyList = document.getElementById("history-list");
const warning = document.getElementById("history-warning");

function validRoll(item) {
  return typeof item?.dice === "string" && /^([1-9][0-9]?)?d[0-9]{1,3}$/.test(item.dice) &&
    ["normal", "advantage", "disadvantage"].includes(item.mode) &&
    Array.isArray(item.rounds) && item.rounds.length >= 1 && item.rounds.length <= 20 &&
    item.rounds.every(r => Number.isInteger(r?.modifier) && Number.isInteger(r.total) &&
      (r.chosen === null || Number.isInteger(r.chosen)) &&
      Array.isArray(r.faces) && r.faces.length >= 1 && r.faces.length <= 99 && r.faces.every(Number.isInteger));
}

function readHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey) || "[]");
    return Array.isArray(items) ? items.filter(validRoll).slice(0, 12) : [];
  } catch (error) {
    if (!(error instanceof SyntaxError)) warning.hidden = false;
    return [];
  }
}

function labels({ dice, mode, rounds }) {
  const modifier = rounds[0].modifier;
  return {
    expression: dice + (modifier ? signed(modifier) : ""),
    mode: translate("mode." + mode),
    rolls: translate(rounds.length === 1 ? "roll.one" : "roll.many", {count: rounds.length}),
  };
}

function restoreInputs(item) {
  bonus.value = signed(item.rounds[0].modifier);
  fields.expression.value = withModifier(item.dice);
  fields.mode.value = item.mode;
  fields.repeat_count.value = item.rounds.length;
  syncSelection();
}

function renderHistory(items) {
  historyList.replaceChildren();
  document.querySelector("#history span").textContent = items.length;
  document.getElementById("history-empty").hidden = items.length > 0;
  for (const item of items) {
    const row = document.getElementById("history-item").content.cloneNode(true);
    const text = labels(item);
    row.querySelector("b").textContent = text.expression;
    row.querySelector("small").textContent = text.mode;
    row.querySelector(".times").textContent = text.rolls;
    const button = row.querySelector("button");
    button.setAttribute("aria-label", translate("restore", text));
    button.addEventListener("click", () => {
      restoreInputs(item);
      showSelection();
      document.querySelector(".error")?.remove();
      fields.expression.focus();
    });
    historyList.append(row);
  }
}

function saveRoll(item) {
  const items = [item, ...readHistory()].slice(0, 12);
  try {
    localStorage.setItem(historyKey, JSON.stringify(items));
    warning.hidden = true;
  } catch {
    warning.hidden = false;
  }
  renderHistory(items);
}

function renderFaces(container, {faces, chosen}) {
  const picked = faces.indexOf(chosen);
  faces.forEach((value, index) => {
    const face = document.createElement("span");
    face.className = "face";
    if (chosen !== null) face.classList.add(index === picked ? "chosen" : "discarded");
    face.textContent = value;
    container.append(face);
  });
  if (chosen !== null) {
    const arrow = document.createElement("span");
    arrow.textContent = "→ " + chosen;
    container.append(arrow);
  }
}

function renderResult(item) {
  stopAnimation?.();
  const view = document.getElementById("roll-result").content.cloneNode(true);
  const { expression, mode, rolls } = labels(item);
  const single = item.rounds.length === 1;
  view.querySelector(".result > span").textContent = expression + " · " + mode + (single ? "" : " · " + rolls);
  const list = view.querySelector("ol");
  const faces = view.querySelector(".single-roll");
  const total = view.querySelector("output");
  if (single) {
    list.remove();
    const round = item.rounds[0];
    total.textContent = round.total;
    renderFaces(faces, round);
    if (round.modifier) {
      const modifier = document.createElement("span");
      modifier.className = "roll-modifier";
      modifier.setAttribute("aria-label", translate("modifier"));
      modifier.textContent = signed(round.modifier);
      faces.append(modifier);
    }
  } else {
    total.remove();
    faces.remove();
    item.rounds.forEach((round, index) => {
      const row = document.getElementById("roll-round").content.cloneNode(true);
      row.querySelector("span").textContent = translate("round", {count: index + 1});
      row.querySelector("[aria-label]").textContent = round.modifier ? signed(round.modifier) : "+0";
      row.querySelector("output").textContent = round.total;
      renderFaces(row.querySelector(".faces"), round);
      list.append(row);
    });
  }
  tray.replaceChildren(view);
}

function showError(key) {
  const error = document.createElement("p");
  error.className = "error";
  error.dataset.key = key;
  error.setAttribute("role", "alert");
  error.textContent = translate(key);
  form.after(error);
}

const recent = readHistory();
renderHistory(recent);
const draft = restoreDraft();
if (recent.length && (!draft || draft.showResult)) {
  if (!draft) restoreInputs(recent[0]);
  renderResult(recent[0]);
}
syncSelection();

window.addEventListener("storage", event => {
  if (event.key !== historyKey && event.key !== null) return;
  const items = readHistory();
  renderHistory(items);
  if (!items.length) {
    stopAnimation?.();
    tray.textContent = translate("empty");
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = form.querySelector(".roll");
  if (button.disabled) return;
  button.disabled = true;
  document.querySelector(".error")?.remove();
  try {
    const response = await fetch(form.action, {method: "POST", body: new FormData(form)});
    const item = await response.json();
    if (!response.ok || !validRoll(item)) {
      showError(messages[item.error] ? item.error : "error.request");
      return;
    }
    renderResult(item);
    saveRoll(item);
    playResult({sides: Number(item.dice.split("d")[1]), rounds: item.rounds});
  } catch {
    showError("error.request");
  } finally {
    button.disabled = false;
  }
});
