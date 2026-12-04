/* Your shares in a stock: the sheet that adds, edits and removes a position. Positions stay on this
   phone. While you type, the sheet says what the shares are worth, so a misread number shows before
   it's saved. */
import { $, usd, parseAmount, decimalSep, sharesLabel } from "../util.js";
import { S, MAX_WATCH, quotes, watchOf, holdingOf, nameOf, saveWatch } from "../state.js";
import { MAX_SHARES, MAX_COST } from "../portfolio.js";
import { openLayer, back } from "./layers.js";
import { showToast } from "./toast.js";
import { addStock } from "./watch.js";
import { render } from "./home.js";
import { paintPageNumbers, paintWatchBtn } from "./stock.js";
import { keepStorage } from "./key.js";

const HINT = "Stays on this phone. The value follows live prices.";
let sym = null;
/** A stored number as this phone writes decimals ("2,5" in French Canada). */
const typed = (v) => String(v).replace(".", decimalSep());
const read = (id) => parseAmount($(id).value, decimalSep());

function afterChange() {
  render();
  paintPageNumbers();
  paintWatchBtn();
}
function showError(input, msg) {
  for (const id of ["pos-shares", "pos-cost"]) $(id).removeAttribute("aria-invalid");
  const err = $("pos-err");
  err.textContent = msg || "";
  err.hidden = !msg;
  if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
}
/** "10 shares are worth $2,000.00 now." once the shares make sense. */
function preview() {
  const shares = read("pos-shares"), q = quotes.get(sym);
  $("pos-hint").textContent = shares > 0 && shares <= MAX_SHARES && q ? sharesLabel(shares) + (shares === 1 ? " is" : " are") + " worth " + usd(shares * q.c) + " now." : HINT;
}

export function openPositionSheet(s, opener) {
  sym = s;
  const w = holdingOf(s);
  $("pos-title").textContent = (w ? "Your " : "Add your ") + s + " shares";
  $("pos-shares").value = w ? typed(w.shares) : "";
  $("pos-cost").value = w && w.cost ? typed(w.cost) : "";
  $("pos-remove").hidden = !w;
  showError(null, "");
  preview();
  openLayer($("pos-sheet"), { opener, focus: $("pos-shares") });
}

function save(e) {
  e.preventDefault();
  const shares = read("pos-shares");
  const costText = $("pos-cost").value.trim(), cost = costText ? read("pos-cost") : undefined;
  if (!(shares > 0 && shares <= MAX_SHARES)) { showError($("pos-shares"), "Enter how many shares you own, like 10 or 2.5."); return; }
  if (costText && !(cost > 0 && cost <= MAX_COST)) { showError($("pos-cost"), "Enter what you paid per share, like 182.50, or leave it empty."); return; }
  // Holding a stock means following it.
  if (!watchOf(sym)) {
    if (S.watch.length >= MAX_WATCH) { showError(null, "Your list is full at " + MAX_WATCH + " stocks. Remove one first."); return; }
    addStock(sym, nameOf(sym), { quiet: true });
  }
  const w = watchOf(sym);
  w.shares = Math.round(shares * 1e6) / 1e6;
  if (cost) w.cost = Math.round(cost * 1e4) / 1e4;
  else delete w.cost;
  saveWatch();
  keepStorage();
  back();
  afterChange();
  showToast(sharesLabel(w.shares) + " of " + sym + " saved");
}
function remove() {
  const s = sym, w = holdingOf(s);
  if (!w) return;
  const was = { shares: w.shares, cost: w.cost };
  delete w.shares;
  delete w.cost;
  saveWatch();
  back();
  afterChange();
  showToast(s + " removed from your holdings", 5000, {
    label: "Undo",
    run: () => {
      const x = watchOf(s);
      if (!x || x.shares) return;
      x.shares = was.shares;
      if (was.cost) x.cost = was.cost;
      saveWatch();
      afterChange();
    }
  });
}

export function initPosition() {
  const sheet = $("pos-sheet");
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) back(); });
  $("pos-form").addEventListener("submit", save);
  $("pos-remove").addEventListener("click", remove);
  for (const id of ["pos-shares", "pos-cost"]) $(id).addEventListener("input", () => { if (!$("pos-err").hidden) showError(null, ""); preview(); });
}
