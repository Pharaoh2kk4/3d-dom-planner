/** Страница задания для ИИ: проверяет ответ до отправки, чтобы ошибку исправил сам ИИ, а не монтажник. */
const VERSION = new URL(import.meta.url).search;
const box = document.getElementById("answer"), send = document.getElementById("send"), said = document.getElementById("said"), kind = document.querySelector("main").dataset.kind;
const say = (text) => { said.textContent = text; };
let check = null;
import(`./plan-photo.js${VERSION}`).then((m) => { check = m.checkAnswer; }, () => { /* без проверки: ответ всё равно разберёт редактор */ });

send.addEventListener("click", async () => {
  const answer = box.value.trim(); if (!answer) return say("Поле «Ответ» пустое.");
  const bad = check?.(answer, kind) || []; if (bad.length) return say(`Ответ не отправлен, исправьте:\n${bad.map((t) => `- ${t}`).join("\n")}`);
  send.disabled = true; say("Отправляю…");
  try {
    const res = await fetch(location.pathname, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer }) }), data = await res.json().catch(() => ({}));
    say(res.ok ? "Ответ отправлен. Монтажник увидит его в редакторе. Больше ничего делать не нужно." : `Не отправилось: ${data.message || `ошибка ${res.status}`}`);
  } catch { say("Не отправилось: нет связи с Home Assistant."); }
  send.disabled = false;
});
