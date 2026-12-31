// Ziehen auf dem Board: Maus sofort, Finger nach kurzem Halten.
export const DragMixin = {
  // ---------- Ziehen (Maus sofort, Finger nach kurzem Halten) ----------
  _down(e) {
    this._downOn = e.target;
    const card = e.target.closest(".ds-card");
    if (!card || e.button > 0 || e.target.closest("button")) return;
    this._endDrag();
    const touch = e.pointerType === "touch";
    const d = (this._drag = { id: card.dataset.id, card, x: e.clientX, y: e.clientY, active: false });
    const start = () => {
      const r = card.getBoundingClientRect();
      d.active = true;
      d.dx = d.x - r.left; d.dy = d.y - r.top;
      d.ghost = card.cloneNode(true);
      d.ghost.classList.add("ghost");
      d.ghost.style.width = `${r.width}px`;
      this.shadowRoot.querySelector(".app").appendChild(d.ghost);
      card.classList.add("lifted");
      this.shadowRoot.querySelector(".board").classList.add("dragging");
      d.from = card.closest("[data-lane]")?.dataset.lane;
      d.last = [d.x, d.y];
      place(d.x, d.y);
      d.scroll = setInterval(() => place(...d.last), 30);
      navigator.vibrate?.(15);
    };
    const place = (x, y) => {
      d.ghost.style.transform = `translate(${x - d.dx}px, ${y - d.dy}px) rotate(2deg)`;
      // Spalte oder, auf dem Handy, deren Reiter.
      const col = this.shadowRoot.elementFromPoint(x, y)?.closest("[data-col]");
      this.shadowRoot.querySelectorAll("[data-col]").forEach((c) => c.classList.toggle("over", c === col));
      d.col = col?.dataset.col;
      d.to = col?.dataset.lane;
      const board = this.shadowRoot.querySelector(".board"), b = board.getBoundingClientRect();
      if (x > b.right - 40) board.scrollBy(14, 0);
      else if (x < b.left + 40) board.scrollBy(-14, 0);
      if (col?.classList.contains("col")) {
        const c = col.getBoundingClientRect();
        if (y > c.bottom - 56) col.scrollBy(0, 14);
        else if (y < c.top + 72) col.scrollBy(0, -14);
      }
      const list = this.shadowRoot.querySelector("#list"), l = list.getBoundingClientRect();
      if (y > l.bottom - 56) list.scrollBy(0, 14);
      else if (y < l.top + 56 && col?.tagName !== "BUTTON") list.scrollBy(0, -14);
    };
    d.move = (ev) => {
      const far = Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8;
      if (!d.active) {
        if (!far) return;
        if (touch) return this._endDrag(); // Wischen: die Seite scrollt normal.
        start();
      }
      d.last = [ev.clientX, ev.clientY];
      place(...d.last);
    };
    d.stop = (ev) => { if (d.active) ev.preventDefault(); };
    d.up = (ev) => {
      const { active, col, id, from, to } = d;
      this._endDrag();
      if (!active) return;
      this._dragged = Date.now();
      if (ev.type === "pointerup" && col) this.drop(id, { col, from, to });
      else this.render();
    };
    if (touch) d.timer = setTimeout(start, 350);
    window.addEventListener("pointermove", d.move);
    window.addEventListener("pointerup", d.up);
    window.addEventListener("pointercancel", d.up);
    window.addEventListener("touchmove", d.stop, { passive: false });
  },
  _endDrag() {
    const d = this._drag;
    if (!d) return;
    this._drag = null;
    clearTimeout(d.timer);
    clearInterval(d.scroll);
    window.removeEventListener("pointermove", d.move);
    window.removeEventListener("pointerup", d.up);
    window.removeEventListener("pointercancel", d.up);
    window.removeEventListener("touchmove", d.stop);
    d.ghost?.remove();
    d.card.classList.remove("lifted");
    this.shadowRoot.querySelector(".board")?.classList.remove("dragging");
    this.shadowRoot.querySelectorAll("[data-col].over").forEach((c) => c.classList.remove("over"));
    if (d.active && this._pending) { this._pending = false; this.render(); }
  },
};
