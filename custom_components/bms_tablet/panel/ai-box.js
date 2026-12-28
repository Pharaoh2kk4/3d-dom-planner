/**
 * Блок «задание для ИИ»: сам ИИ работает снаружи. Отдать ему задание можно двумя путями:
 * скопировать текст в чат или открыть временную страницу для ИИ, который умеет работать в браузере.
 * Ответ возвращается со страницы сам, а из чата его вставляют сюда.
 */
export const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** В буфер обмена. По http он закрыт, остаётся старый способ. */
export async function copyText(text, near) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* дальше старый способ */ }
  const box = document.createElement("textarea"); box.value = text; box.style.cssText = "position:fixed;opacity:0"; near.append(box); box.select();
  const done = document.execCommand("copy"); box.remove(); return done;
}

export const BOX_STYLE = `
.ai{display:block}.ai .ways{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr));gap:12px;margin:0 0 14px}
.ai .way{padding:14px 16px;border-radius:12px;background:var(--secondary-background-color)}
.ai .way b{display:block;margin:0 0 4px;font-size:15px;font-weight:500}.ai .hint{margin:4px 0 10px}
.ai .acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ai textarea{box-sizing:border-box;width:100%;height:96px;resize:vertical;padding:10px;border-radius:10px;border:1px solid var(--divider-color);background:var(--primary-background-color);color:inherit;font:12px/1.45 ui-monospace,Consolas,monospace}
.ai .said{margin:8px 0 0;font-size:13px;line-height:1.5}.ai .said:empty{display:none}.ai .said.bad{color:var(--error-color,#e06666)}
.ai .came{margin:0 0 14px;padding:12px 16px;border-left:3px solid #37c58e;background:var(--secondary-background-color);border-radius:0 12px 12px 0}
.ai .came[hidden],.ai [hidden]{display:none}.ai .link{overflow-wrap:anywhere;font:12px/1.5 ui-monospace,Consolas,monospace;margin:8px 0}
`;

export class AiBox {
  /**
   * o: {ws(type, extra), make(): Promise<{kind, title, text, photos}>, apply(text): Promise, lead - что приложить к тексту, extra - кнопки рядом с «Скопировать»}.
   * make и apply бросают Error с понятным текстом.
   */
  constructor(o) {
    this.o = o; this.page = null; this.seen = 0;
    this.el = document.createElement("div"); this.el.className = "ai"; this.el.setAttribute("data-ai", "");
    this.el.innerHTML = `<div class="ways">
      <div class="way"><b>Через чат</b><p class="hint">${esc(o.lead)}</p><div class="acts"><button data-ai="copy" class="primary">Скопировать задание</button>${o.extra || ""}</div><p class="said" role="status" data-said="copy"></p></div>
      <div class="way"><b>Через браузер с ИИ</b><p class="hint">Для ИИ, который сам работает в браузере на этом компьютере. Он откроет страницу, возьмёт с неё задание и оставит там ответ.</p>
        <div class="acts"><button data-ai="page">Открыть страницу для ИИ</button><button data-ai="page-copy" hidden>Скопировать просьбу со ссылкой</button><button data-ai="page-off" hidden>Закрыть доступ</button></div>
        <p class="link" data-role="link" hidden></p><p class="said" role="status" data-said="page"></p></div></div>
      <div class="came" data-role="came" hidden><b>ИИ прислал ответ</b><div class="acts" style="margin-top:8px"><button data-ai="take" class="primary">Применить</button></div></div>
      <textarea data-ai="answer" aria-label="Ответ ИИ" placeholder="Сюда вставьте ответ из чата" spellcheck="false"></textarea>
      <div class="acts" style="margin-top:10px"><button data-ai="apply" class="primary">Применить ответ</button><label class="hint" style="margin:0">или файл: <input type="file" accept=".json,.txt,.md,application/json,text/plain" data-ai="file"></label></div>
      <p class="said bad" role="alert" data-said="error"></p>`;
    this.el.addEventListener("click", (e) => { const act = e.target.closest("button")?.dataset.ai; if (act) { e.stopPropagation(); this._act(act); } });
    this.el.addEventListener("change", (e) => { if (e.target.dataset.ai !== "file") return; e.stopPropagation(); e.target.files[0]?.text().then((v) => { this._at("answer").value = v; this.say("error", ""); }); });
  }

  _at(name) { return this.el.querySelector(`[data-ai="${name}"]`); }
  _role(name) { return this.el.querySelector(`[data-role="${name}"]`); }
  say(where, text) { this.el.querySelector(`[data-said="${where}"]`).textContent = text; }

  async _act(act) {
    this.say("error", "");
    try {
      if (act === "copy") { const t = await this.o.make(); this.say("copy", (await copyText(t.text, this.el)) ? this.o.copied?.(t) || "Скопировано." : "Браузер не дал скопировать."); }
      else if (act === "page") await this._open();
      else if (act === "page-copy") this.say("page", (await copyText(`Открой страницу ${this.url}\nТам задание и поле для ответа. Выполни задание целиком, вставь ответ в поле «Ответ» и нажми «Отправить ответ». Если страница напишет, что в ответе ошибка, исправь и отправь снова.`, this.el)) ? "Скопировано. Вставьте это своему ИИ. Жду ответ…" : "Браузер не дал скопировать.");
      else if (act === "page-off") await this._close();
      else if (act === "take") { await this.o.apply(this.arrived); this._role("came").hidden = true; await this._close(); }
      else if (act === "apply") { const v = this._at("answer").value; if (!v.trim()) return this.say("error", "Сначала вставьте ответ ИИ"); await this.o.apply(v); this._at("answer").value = ""; }
    } catch (err) { this.say("error", err?.message || String(err)); }
  }

  async _open() {
    const tab = window.open("about:blank", "_blank"); // вкладку открывает само нажатие, иначе браузер её не пустит
    try {
      const t = await this.o.make(), got = await this.o.ws("ai", { action: "open", task: { kind: t.kind, title: t.title, text: t.text, photos: t.photos || [] } });
      if (this.page) this.o.ws("ai", { action: "close", key: this.page }).catch(() => {});
      this.page = got.key; this.seen = 0; this.url = new URL(got.path, location.origin).href; this._role("came").hidden = true;
      if (tab) { tab.opener = null; tab.location = this.url; }
    } catch (err) { tab?.close(); throw err; }
    const link = this._role("link"); link.hidden = false; link.textContent = this.url; this._at("page").textContent = "Обновить задание"; for (const b of ["page-copy", "page-off"]) this._at(b).hidden = false;
    this.say("page", "Страница открыта на 3 часа. Кто знает ссылку, тот видит задание и фото, поэтому давайте её только своему ИИ. Адресов приборов и ключей Home Assistant там нет. Жду ответ…");
    clearInterval(this.timer); this.timer = setInterval(() => this._look(), 4000);
  }

  async _look() {
    if (!this.el.isConnected || !this.page) return;
    const key = this.page, got = await this.o.ws("ai", { action: "state", key }).catch(() => null); if (!got || key !== this.page) return;
    if (!got.open) return this._shut("Страница закрылась: прошло время или Home Assistant перезапускали. Откройте новую.");
    if (got.count > this.seen) { this.seen = got.count; this.arrived = got.answer; this._role("came").hidden = false; this.say("page", "Ответ пришёл."); }
  }

  async _close() { const key = this.page; if (!key) return; this._shut("Доступ по ссылке закрыт."); await this.o.ws("ai", { action: "close", key }).catch(() => {}); }
  _shut(text) { clearInterval(this.timer); this.page = null; this._role("link").hidden = true; this._at("page").textContent = "Открыть страницу для ИИ"; for (const b of ["page-copy", "page-off"]) this._at(b).hidden = true; this.say("page", text); }
}
