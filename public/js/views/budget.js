// Tab «Budget»: Jahresbudget bearbeiten, neues Jahr aus Vorlage erstellen
import { h, toast, modal, confirmDialog, debounce } from '../ui.js';
import { state, api, render, setYear, yearList, reload } from '../app.js';
import { FREQS, evalExpr, lineMonthly, lineYearly, parentOf, cashflow, monitorPot, fmt, fmt0, extraMonths, MONTHS_SHORT, isDirect } from '../calc.js';

let draft = null; // Arbeitskopie des Jahres
let draftYear = null;
let draftRev = null;
let calcFns = [];
let saveState = 'saved';
let statusEl;

const rid = () => Math.random().toString(36).slice(2, 10);

function ensureDraft() {
  if (draft && draftYear === state.year && (saveState !== 'saved' || draftRev === state.data.rev)) return;
  draft = structuredClone(state.data.years[state.year]);
  draftYear = state.year;
  draftRev = state.data.rev;
}

const persist = debounce(async () => {
  setStatus('saving');
  try {
    const res = await api('PUT', '/api/budget/' + draftYear, draft);
    state.data.years[draftYear] = res.year;
    draftRev = state.data.rev;
    setStatus('saved');
  } catch (e) {
    setStatus('error');
    toast(e.message, { error: true });
  }
}, 700);

function setStatus(s) {
  saveState = s;
  state.busy = s !== 'saved';
  if (statusEl) {
    statusEl.textContent = { saving: 'Speichert …', saved: 'Gespeichert ✓', dirty: 'Änderungen …', error: 'Nicht gespeichert!' }[s];
    statusEl.className = 'save-status ' + s;
  }
}

function changed() {
  setStatus('dirty');
  recompute();
  persist();
}

function recompute() {
  for (const fn of calcFns) fn();
}

export function renderBudget() {
  const root = h('div', { class: 'view budget' });
  if (!state.data.years[state.year]) {
    root.append(h('section', { class: 'card' }, h('p', null, 'Noch kein Budget vorhanden.'), newYearButton()));
    return root;
  }
  ensureDraft();
  calcFns = [];
  statusEl = h('span', { class: 'save-status' });
  setStatus(saveState === 'error' ? 'error' : saveState === 'saved' ? 'saved' : saveState);

  root.append(
    h('div', { class: 'budget-toolbar' },
      h('h1', null, `Budget ${state.year}`),
      statusEl,
      h('div', { class: 'spacer' }),
      newYearButton(),
      h('button', { class: 'btn ghost', onclick: deleteYear }, 'Jahr löschen')
    ),
    summaryCard(),
    h('div', { class: 'budget-main' },
      linesCard('Einkommen', draft.income, { income: true }),
      ...draft.pots.map((p, i) => potCard(p, i)),
      h('button', { class: 'btn block dashed', onclick: addPot }, '+ Topf hinzufügen')
    )
  );
  recompute();
  return root;
}

// ---------- Zeilen (Einkommen oder Budgetposten) ----------
function linesCard(title, lines, opts = {}) {
  const body = h('tbody');
  const rebuild = () => {
    body.replaceChildren(...lines.map((l, i) => lineRow(l, i, lines, rebuild, opts)));
    recompute();
  };
  rebuild();
  const totalM = h('span');
  const totalY = h('span');
  calcFns.push(() => {
    totalM.textContent = fmt(lines.reduce((a, l) => a + lineMonthly(l), 0));
    totalY.textContent = fmt(lines.reduce((a, l) => a + lineYearly(l), 0));
  });
  const table = h('table', { class: 'lines' },
    h('thead', null, h('tr', null, h('th', null, 'Posten'), h('th', null, 'Betrag'), h('th', null, 'Rhythmus'), h('th', { class: 'num' }, 'pro Monat'), h('th', { class: 'num' }, 'pro Jahr'), noSavingCol(opts) ? null : h('th', { class: 'center', title: 'Geht auf ein Sparkonto (z.B. Säule 3a) und zählt in der Zusammenfassung zum Sparen' }, 'Sparen'), h('th'))),
    body,
    h('tfoot', null, h('tr', null, h('th', null, 'Total'), h('td'), h('td'), h('td', { class: 'num' }, totalM), h('td', { class: 'num' }, totalY), noSavingCol(opts) ? null : h('td'), h('td')))
  );
  const add = h('button', { class: 'link', onclick: () => { lines.push({ id: rid(), name: '', expr: '0', freq: 12 }); rebuild(); changed(); body.lastChild?.querySelector('input')?.focus(); } }, '+ Posten');
  if (opts.embed) return h('div', null, h('div', { class: 'table-scroll' }, table), add);
  return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, title)), h('div', { class: 'table-scroll' }, table), add);
}

// Spalte «Sparen» nur bei Ausgaben-Töpfen (beim Einkommen und in Sparziel-Töpfen sinnlos)
const noSavingCol = (opts) => opts.income || opts.pot?.kind === 'saving';

function lineRow(l, i, lines, rebuild, opts) {
  const m = h('td', { class: 'num' });
  const y = h('td', { class: 'num' });
  const exprInput = h('input', {
    class: 'expr', value: l.expr, inputmode: 'decimal', 'aria-label': 'Betrag oder Rechnung',
    oninput: (e) => { l.expr = e.target.value; changed(); },
  });
  calcFns.push(() => {
    const sub = !opts.income && lineYearly(l) === 0;
    const direct = !opts.income && opts.pot && isDirect(opts.pot, l);
    m.textContent = sub ? '–' : direct ? 'direkt' : fmt(lineMonthly(l));
    m.title = direct ? 'Wird im Fälligkeitsmonat bezahlt, nicht monatlich zurückgelegt' : '';
    y.textContent = sub ? '–' : fmt(lineYearly(l));
    m.classList.toggle('muted', sub || direct);
    y.classList.toggle('muted', sub);
    exprInput.classList.toggle('invalid', !Number.isFinite(evalExpr(l.expr)));
    exprInput.title = Number.isFinite(evalExpr(l.expr)) ? '= ' + fmt(evalExpr(l.expr)) : 'Ungültige Rechnung';
  });
  // Betrag 0 → Unterkategorie: statt Rhythmus wählt man, zu welchem Budget-Posten sie gehört
  const isSub = () => !opts.income && lineYearly(l) === 0;
  const freqCell = h('td');
  const fillFreq = () => {
    if (isSub()) {
      const budgetLines = lines.filter((x) => x !== l && lineYearly(x) !== 0);
      const current = parentOf({ lines }, l);
      freqCell.replaceChildren(h('select', { 'aria-label': 'Gehört zu', class: 'parent-select', title: 'Unterkategorie: zählt zum Budget dieses Postens',
        onchange: (e) => { l.parent = e.target.value; changed(); } },
        h('option', { value: '', selected: !current }, budgetLines.length ? 'eigene Kategorie' : 'Kategorie ohne Budget'),
        budgetLines.map((b) => h('option', { value: b.name, selected: b.name === current }, '↳ ' + (b.name || '…')))));
    } else {
      const freqSel = h('select', { 'aria-label': 'Rhythmus', onchange: (e) => { l.freq = Number(e.target.value); changed(); fillFreq(); } },
        FREQS.filter((f) => opts.income || f.v !== 13).map((f) => h('option', { value: f.v, selected: f.v === Number(l.freq) }, f.label)));
      // Jährliche Posten: monatlich zurücklegen (Standard) oder direkt im Fälligkeitsmonat aus der Einmalzahlung bezahlen
      const months = extraMonths(Number(l.freq) || 12);
      const canDirect = !opts.income && opts.pot?.kind !== 'saving' && Number(l.freq) !== 12 && Number(l.freq) !== 13 && months.length;
      const directSel = canDirect ? h('select', {
        'aria-label': 'Bezahlung', class: 'direct-select' + (l.direct ? ' on' : ''),
        title: 'zurücklegen: jeden Monat ein Zwölftel aufs Konto (z.B. Steuern, Serafe) · direkt: im Fälligkeitsmonat aus dem 13. Lohn bzw. der Einmalzahlung bezahlt (z.B. Säule 3a)',
        onchange: (e) => { l.direct = e.target.value === '1'; e.target.classList.toggle('on', l.direct); changed(); },
      },
        h('option', { value: '', selected: !l.direct }, 'zurücklegen'),
        h('option', { value: '1', selected: !!l.direct }, `direkt im ${months.map((m) => MONTHS_SHORT[m - 1]).join('/')}`)) : null;
      freqCell.replaceChildren(...[freqSel, directSel].filter(Boolean)); // replaceChildren(null) würde «null» als Text einfügen
    }
  };
  fillFreq();
  exprInput.addEventListener('change', () => rebuild()); // Wechsel Budget-Posten ↔ Unterkategorie
  let oldName = l.name;
  return h('tr', null,
    h('td', null, h('input', {
      value: l.name, placeholder: 'Bezeichnung', 'aria-label': 'Bezeichnung',
      onfocus: () => (oldName = l.name),
      oninput: (e) => { l.name = e.target.value; changed(); },
      onchange: () => opts.pot && renameCategory(opts.pot, oldName, l.name),
    })),
    h('td', null, exprInput),
    freqCell,
    m, y,
    noSavingCol(opts) ? null : h('td', { class: 'center' }, isSub() ? null : h('input', { type: 'checkbox', checked: !!l.saving, 'aria-label': 'Sparen', title: 'Geht auf ein Sparkonto (z.B. Säule 3a)', onchange: (e) => { l.saving = e.target.checked; changed(); } })),
    h('td', { class: 'row-actions' },
      h('button', { class: 'icon-btn sm', title: 'Nach oben', disabled: i === 0, onclick: () => { [lines[i - 1], lines[i]] = [lines[i], lines[i - 1]]; rebuild(); changed(); } }, '↑'),
      h('button', { class: 'icon-btn sm', title: 'Entfernen', onclick: async () => {
        const used = opts.pot ? state.data.transactions.filter((t) => t.pot === opts.pot.key && t.cat === l.name && t.date.startsWith(draftYear + '-')).length : 0;
        const msg = `«${l.name || 'Posten ohne Namen'}» entfernen?` + (used ? ` ${used} Buchungen ${draftYear} haben diese Kategorie; sie bleiben erhalten und erscheinen danach als «nicht im Budget».` : '');
        if (!(await confirmDialog(opts.income ? 'Einkommen entfernen' : 'Posten entfernen', msg, 'Entfernen', true))) return;
        lines.splice(lines.indexOf(l), 1); rebuild(); changed();
      } }, '✕')
    )
  );
}

async function renameCategory(pot, from, to) {
  if (!from || from === to) return;
  const used = state.data.transactions.some((t) => t.pot === pot.key && t.cat === from && t.date.startsWith(draftYear + '-'));
  if (!used) return;
  if (!(await confirmDialog('Kategorie umbenennen', `Sollen die bestehenden Buchungen ${draftYear} von «${from}» auf «${to}» umgestellt werden?`, 'Umstellen'))) return;
  try {
    const r = await api('POST', '/api/tx/rename-cat', { year: draftYear, pot: pot.key, from, to });
    for (const t of state.data.transactions) if (t.pot === pot.key && t.cat === from && t.date.startsWith(draftYear + '-')) t.cat = to;
    toast(`${r.count} Buchungen umgestellt`);
  } catch (e) {
    toast(e.message, { error: true });
  }
}

// ---------- Töpfe ----------
function potCard(p, idx) {
  const sum = h('span', { class: 'pot-sum' });
  calcFns.push(() => {
    const mo = p.lines.reduce((a, l) => a + lineMonthly(l), 0);
    sum.textContent = `${fmt0(mo)} / Monat`;
  });
  const move = (d) => {
    const j = idx + d;
    if (j < 0 || j >= draft.pots.length) return;
    [draft.pots[idx], draft.pots[j]] = [draft.pots[j], draft.pots[idx]];
    changed();
    render();
  };
  return h('section', { class: 'card pot-edit', style: { '--c': p.color } },
    h('div', { class: 'pot-edit-head' },
      h('input', { type: 'color', value: p.color, 'aria-label': 'Farbe', oninput: (e) => { p.color = e.target.value; e.target.closest('.pot-edit').style.setProperty('--c', p.color); changed(); } }),
      h('input', { class: 'pot-name', value: p.name, 'aria-label': 'Name des Topfs', oninput: (e) => { p.name = e.target.value; changed(); } }),
      sum,
      h('div', { class: 'row-actions' },
        h('button', { class: 'icon-btn sm', title: 'Nach oben', disabled: idx === 0, onclick: () => move(-1) }, '↑'),
        h('button', { class: 'icon-btn sm', title: 'Nach unten', disabled: idx === draft.pots.length - 1, onclick: () => move(1) }, '↓'),
        h('button', { class: 'icon-btn sm', title: 'Topf entfernen', onclick: () => removePot(idx) }, '✕')
      )
    ),
    h('div', { class: 'pot-opts' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.tracked, onchange: (e) => { p.tracked = e.target.checked; changed(); } }), ' Ausgaben erfassen & überwachen'),
      h('label', null, 'Art ', h('select', { onchange: (e) => { p.kind = e.target.value; if (p.kind === 'saving') { p.carryover = 0; p.lines.forEach((l) => delete l.saving); } changed(); render(); } },
        h('option', { value: 'expense', selected: p.kind !== 'saving' }, 'Ausgaben'),
        h('option', { value: 'saving', selected: p.kind === 'saving' }, 'Sparziel'))),
      h('label', null, 'Konto ', h('input', { class: 'short', value: p.account, oninput: (e) => { p.account = e.target.value; changed(); } })),
      p.kind === 'saving' ? null : h('label', { title: 'Saldo aus dem Vorjahr (z.B. Ferienkonto)' }, 'Übertrag ', h('input', { class: 'short num', inputmode: 'decimal', value: p.carryover || 0, oninput: (e) => { p.carryover = evalExpr(e.target.value) || 0; changed(); } }))
    ),
    linesCard('', p.lines, { embed: true, pot: p })
  );
}

function addPot() {
  const key = 'topf-' + rid();
  draft.pots.push({ key, name: 'Neuer Topf', account: '', color: '#475569', tracked: true, kind: 'expense', carryover: 0, lines: [{ id: rid(), name: 'Neuer Posten', expr: '0', freq: 12 }] });
  changed();
  render();
}

async function removePot(idx) {
  const p = draft.pots[idx];
  const n = state.data.transactions.filter((t) => t.pot === p.key && t.date.startsWith(draftYear + '-')).length;
  const msg = n ? `Achtung: ${n} Buchungen ${draftYear} gehören zu «${p.name}». Sie bleiben erhalten, erscheinen aber nicht mehr in der Übersicht.` : `«${p.name}» entfernen?`;
  if (!(await confirmDialog('Topf entfernen', msg, 'Entfernen', true))) return;
  draft.pots.splice(idx, 1);
  changed();
  render();
}

// ---------- Zusammenfassung ----------
/** «Geht das Budget auf?» – Monat, Einmalzahlungen (13. Lohn), ganzes Jahr + Überweisungen pro Topf */
function summaryCard() {
  const verdict = h('div', { class: 'verdict' });
  const steps = h('div', { class: 'flow-steps' });
  const tbody = h('tbody');
  const tfoot = h('tfoot');
  const quota = (v, base) => (base ? `${Math.round((v / base) * 1000) / 10} %` : '–');
  const signed = (v) => (v > 0.5 ? '+' : v < -0.5 ? '−' : '') + fmt0(Math.abs(v));
  const row = (label, value, cls = '') => h('div', { class: 'flow-row ' + cls }, h('span', null, label), h('span', { class: 'num' }, signed(value)));
  const step = (title, sub, rows, result) => h('section', { class: 'flow-step' }, h('h3', null, title), h('p', { class: 'hint' }, sub), rows, result);

  calcFns.push(() => {
    const c = cashflow(draft);
    const mb = c.monthBalance, yb = c.yearBalance;
    let cls, text;
    if (c.hasSaving) {
      // Sparen = was am Ende des Zyklus übrig bleibt → Vergleich mit dem Sparziel
      const diff = c.savingYearly - c.savingTargetYearly;
      if (c.savingMonthly < -0.5) { cls = 'bad'; text = `Jeden Monat fehlen ${fmt0(-c.savingMonthly)} – schon ohne Sparen reicht der Lohn nicht.`; }
      else if (diff >= -0.5) { cls = 'good'; text = `Sparziel erreichbar: ${fmt0(c.savingYearly)} von ${fmt0(c.savingTargetYearly)} im Jahr (${signed(diff)}).`; }
      else { cls = 'warn'; text = `Sparziel nicht erreichbar: ${fmt0(c.savingYearly)} von ${fmt0(c.savingTargetYearly)} im Jahr (${signed(diff)}).`; }
      if (c.savingMonthly >= -0.5 && c.fixedSavingYearly) text += ` Total gespart inkl. fester Sparposten: ${fmt0(c.totalSavingYearly)}${c.incomeYearly ? ` (${quota(c.totalSavingYearly, c.incomeYearly)} vom Einkommen)` : ''}.`;
    } else if (yb < -0.5) { cls = 'bad'; text = `Geht nicht auf: Übers Jahr fehlen ${fmt0(-yb)}.`; }
    else if (mb < -0.5 && c.incomeExtra > 0) { cls = 'warn'; text = `Geht auf – aber nur dank dem 13. Lohn: Jeden Monat fehlen ${fmt0(-mb)}, übers Jahr bleiben ${fmt0(yb)}.`; }
    else if (mb < -0.5) { cls = 'bad'; text = `Jeden Monat fehlen ${fmt0(-mb)}.`; }
    else { cls = 'good'; text = `Geht auf: Jeden Monat bleiben ${fmt0(mb)}, übers Jahr ${fmt0(yb)}.`; }
    verdict.className = 'verdict ' + cls;
    verdict.replaceChildren(h('span', { class: 'verdict-icon' }, cls === 'good' ? '✓' : cls === 'warn' ? '!' : '✕'), h('span', null, text));

    if (c.hasSaving) {
      const sm = c.savingMonthly;
      const diff = c.savingYearly - c.savingTargetYearly;
      steps.replaceChildren(
        step('1 · Jeden Monat', 'Was nach allen Überweisungen am Ende des Zyklus übrig bleibt, geht aufs Sparkonto.', [
          row('Lohn', c.incomeMonthly, 'in'),
          row('Überweisungen ohne Sparen', -c.spendMonthly, 'out'),
        ], h('div', null,
          row('bleibt fürs Sparen', sm, 'result ' + (sm < -0.5 ? 'neg' : sm < c.savingTargetMonthly - 0.5 ? 'short' : 'pos')),
          h('p', { class: 'hint target' }, `Ziel ${fmt0(c.savingTargetMonthly)} pro Monat`))),
        step('2 · Einmal im Jahr', c.directItems.length ? 'Einmalzahlungen abzüglich direkt bezahlter Posten gehen aufs Sparkonto.' : c.extras.length ? 'Geht vollständig aufs Sparkonto.' : 'Keine Einmalzahlungen budgetiert.', [
          ...c.extras.map((e) => row(e.name, e.amount, 'in')),
          ...c.directItems.map((d) => row(`${d.name} (direkt ${d.when})`, -d.amount, 'out')),
        ], row('zusätzlich fürs Sparen', c.incomeExtra - c.directYearly, 'result ' + (c.incomeExtra - c.directYearly > 0.5 ? 'pos' : c.incomeExtra - c.directYearly < -0.5 ? 'neg' : ''))),
        step('3 · Sparen im Jahr', 'Monatlicher Rest × 12 plus Einmalzahlungen gegen das Sparziel.', [
          row(`12 × ${fmt0(sm)} ${c.incomeExtra - c.directYearly < 0 ? '−' : '+'} ${fmt0(Math.abs(c.incomeExtra - c.directYearly))}`, c.savingYearly, 'in'),
          row('Sparziel', -c.savingTargetYearly, 'out'),
        ], h('div', { class: 'flow-end' },
          row(diff < -0.5 ? 'unter dem Ziel' : 'über dem Ziel', diff, 'result ' + (diff < -0.5 ? 'neg' : 'pos')),
          c.fixedSaving.length ? h('div', { class: 'flow-total' },
            row('Sparkonto', Math.max(0, c.savingYearly), 'in'),
            row(`Feste Sparposten (${c.fixedSaving.map((x) => x.name).join(', ')})`, c.fixedSavingYearly, 'in'),
            row(`Total gespart · ${quota(c.totalSavingYearly, c.incomeYearly)} vom Einkommen`, c.totalSavingYearly, 'result pos')) : null))
      );
    } else {
      steps.replaceChildren(
        step('1 · Jeden Monat', 'Lohn, der jeden Monat kommt, gegen alles, was jeden Monat auf die Konten muss.', [
          row('Lohn', c.incomeMonthly, 'in'),
          row('Überweisungen auf die Konten', -c.outMonthly, 'out'),
        ], row(mb < 0 ? 'fehlen pro Monat' : 'bleiben pro Monat', mb, 'result ' + (mb < -0.5 ? 'neg' : 'pos'))),
        step('2 · Einmal im Jahr', c.extras.length || c.directItems.length ? 'Einmalzahlungen und direkt bezahlte Posten gleichen sich mit den Monaten aus.' : 'Keine Einmalzahlungen budgetiert.', [
          ...c.extras.map((e) => row(e.name, e.amount, 'in')),
          ...c.directItems.map((d) => row(`${d.name} (direkt ${d.when})`, -d.amount, 'out')),
          row(mb < 0 ? '12 Monate Fehlbetrag' : '12 Monate Überschuss', mb * 12, mb < 0 ? 'out' : 'in'),
        ], row('bleiben nach Ausgleich', yb, 'result ' + (yb < -0.5 ? 'neg' : 'pos'))),
        step('3 · Ganzes Jahr', 'Kontrolle: Jahreseinkommen gegen alle Jahresausgaben.', [
          row('Einkommen im Jahr', c.incomeYearly, 'in'),
          row('Ausgaben im Jahr', -c.outYearly, 'out'),
        ], row(yb < 0 ? 'fehlen im Jahr' : 'Reserve im Jahr', yb, 'result ' + (yb < -0.5 ? 'neg' : 'pos')))
      );
    }

    const potRow = (p, saving) => h('tr', { class: saving ? 'saving' : '', style: { '--c': p.color } },
      h('th', null, h('span', { class: 'dot' }), p.name, p.account ? h('small', { class: 'muted' }, ' → ' + p.account) : null,
        saving ? h('small', { class: 'tag-rest' }, 'Rest am Zyklusende') : null,
        !saving && p.savingMonthly ? h('small', { class: 'tag-rest' }, `davon Sparen ${fmt0(p.savingMonthly)}`) : null,
        !saving && p.direct ? h('small', { class: 'tag-rest', title: 'Wird im Fälligkeitsmonat direkt bezahlt und nicht monatlich zurückgelegt' }, `+ direkt ${fmt0(p.direct)}/Jahr`) : null),
      h('td', { class: 'num' }, saving ? '' : p.running ? fmt0(p.running) : '–'),
      h('td', { class: 'num' }, saving ? '' : p.reserve ? fmt0(p.reserve) : '–'),
      h('td', { class: 'num strong' }, saving ? `Ziel ${fmt0(p.monthly)}` : fmt0(p.monthly)),
      h('td', { class: 'num muted' }, saving ? `Ziel ${fmt0(p.yearly)}` : fmt0(p.yearly)));
    const spend = c.hasSaving ? c.spendPots : c.pots;
    const tot = (k) => spend.reduce((a, p) => a + p[k], 0);
    tbody.replaceChildren(...spend.map((p) => potRow(p, false)));
    tfoot.replaceChildren(
      h('tr', null, h('th', null, c.hasSaving ? 'Total Überweisungen' : 'Total'), h('td', { class: 'num' }, fmt0(tot('running'))), h('td', { class: 'num' }, fmt0(tot('reserve'))), h('td', { class: 'num' }, fmt0(tot('monthly'))), h('td', { class: 'num' }, fmt0(tot('yearly')))),
      ...(c.hasSaving ? c.savingPots.map((p) => potRow(p, true)) : []));
  });

  return h('section', { class: 'card summary' },
    h('div', { class: 'card-head' }, h('h2', null, 'Geht das Budget auf?')),
    verdict,
    steps,
    h('details', { class: 'transfers', open: true },
      h('summary', null, 'Monatliche Überweisungen pro Topf'),
      h('div', { class: 'table-scroll' },
        h('table', { class: 'sum-table' },
          h('thead', null, h('tr', null, h('th', null, 'Topf → Konto'), h('th', { class: 'num', title: 'Monatliche Posten' }, 'laufend'), h('th', { class: 'num', title: 'Jährliche/halbjährliche Rechnungen ÷ 12' }, '+ Rückstellung'), h('th', { class: 'num' }, '= pro Monat'), h('th', { class: 'num' }, 'pro Jahr'))),
          tbody, tfoot)),
      h('p', { class: 'hint' }, '«Rückstellung» = jährliche Rechnungen (z.B. Steuern, Krankenkasse, Serafe) geteilt durch 12. So viel muss jeden Monat aufs Konto, damit die Rechnung bei Fälligkeit gedeckt ist.')),
    h('p', { class: 'hint' }, 'Beträge dürfen Rechnungen sein (z.B. 1500+120 oder 2*7000). Auszahlung: «13×» = 12 Monatslöhne + 13. Lohn im Dezember · halbjährlich = Juni/Dezember · jährlich = Dezember · quartalsweise = März/Juni/Sept./Dezember.')
  );
}

// ---------- Jahre ----------
function newYearButton() {
  return h('button', { class: 'btn primary', onclick: newYearDialog }, '+ Neues Jahr');
}

async function newYearDialog() {
  const years = yearList();
  const next = (years[years.length - 1] || new Date().getFullYear() - 1) + 1;
  const f = { year: next, from: years.includes(state.year) ? state.year : years[years.length - 1] || '' };
  const carryWrap = h('div');
  const carry = {};
  const fillCarry = () => {
    const src = state.data.years[f.from];
    carryWrap.replaceChildren();
    if (!src) return;
    const pots = src.pots.filter((p) => p.tracked && p.kind !== 'saving');
    carryWrap.append(
      h('p', { class: 'hint' }, 'Übertrag = voraussichtlicher Saldo Ende Jahr (inkl. geplanter Ausgaben). Kann angepasst werden.'),
      h('div', { class: 'form-grid' }, pots.map((p) => {
        const mon = monitorPot(p, Number(f.from), state.data.transactions);
        carry[p.key] = Math.round(mon.forecast);
        return h('label', null, `Übertrag ${p.name}`, h('input', { inputmode: 'decimal', value: carry[p.key], oninput: (e) => (carry[p.key] = evalExpr(e.target.value) || 0) }));
      }))
    );
  };
  fillCarry();
  const body = h('div', null,
    h('div', { class: 'form-grid' },
      h('label', null, 'Jahr', h('input', { type: 'number', value: f.year, min: 2000, max: 2100, oninput: (e) => (f.year = Number(e.target.value)) })),
      h('label', null, 'Vorlage', h('select', { onchange: (e) => { f.from = e.target.value; fillCarry(); } },
        years.map((y) => h('option', { value: y, selected: y === f.from }, `Budget ${y} kopieren`)),
        h('option', { value: '' }, 'Leere Vorlage')))
    ),
    carryWrap
  );
  const ok = await modal('Neues Budgetjahr', body, [
    { label: 'Abbrechen', value: false },
    { label: 'Erstellen', primary: true, value: true },
  ]);
  if (!ok) return;
  try {
    await api('POST', `/api/budget/${f.year}/create`, { from: f.from || null, carryover: f.from ? carry : null });
    await reload();
    draft = null;
    setYear(f.year);
    location.hash = 'budget';
    toast(`Budget ${f.year} erstellt`);
  } catch (e) {
    toast(e.message, { error: true });
  }
}

async function deleteYear() {
  const n = state.data.transactions.filter((t) => t.date.startsWith(state.year + '-')).length;
  const ok = await confirmDialog(`Budget ${state.year} löschen?`, `Das Budget wird gelöscht. ${n} Buchungen bleiben erhalten, werden aber ohne Budget nicht mehr ausgewertet.`, 'Löschen', true);
  if (!ok) return;
  await api('DELETE', '/api/budget/' + state.year);
  await reload();
  draft = null;
  render();
}
