// Viste "Bilancio" e "Anno" del modulo Spese: solo HTML, i calcoli stanno in budget.js.
import { monthView, formatEuro, monthKey, addMonths } from './logic.js';
import { computeMonth, monthSeries, accumulate, goalEta, latestOf, startOf, currentOf, formatPercent } from './budget.js';
import { currentVersions } from '../../core/versions.js';
import { esc } from '../../core/ui.js';

const hue = i => `hsl(${i * 53 + 160} 55% 48%)`;
const euro0 = c => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(c / 100);
const date = mk => new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1, 1);
export const monthName = mk => date(mk).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
export const monthShort = mk => date(mk).toLocaleDateString('it-IT', { month: 'short', year: 'numeric' });
export const modeLabel = b => b.mode === 'amount' ? formatEuro(b.value) : b.mode === 'percent' ? formatPercent(b.value) : 'il resto';
export const kindLabel = x => x.kind === 'once' ? 'una tantum'
  : x.kind === 'yearly' ? `ogni anno a ${date(x.firstMonth).toLocaleDateString('it-IT', { month: 'long' })}` : 'ogni mese';

const nav = (s, step, label) => `<div class="mnav"><button data-nav="-${step}" aria-label="${step === 12 ? 'Anno precedente' : 'Mese precedente'}">‹</button><button id="today" class="cap" aria-label="Torna al periodo corrente">${label}</button><button data-nav="${step}" aria-label="${step === 12 ? 'Anno successivo' : 'Mese successivo'}">›</button></div>`;

// Elenco di tutte le entrate extra attive (anche di altri mesi), per poterle modificare da qualunque mese.
function extrasList(s) {
  const xs = currentVersions(s.extras).sort((a, b) => a.firstMonth.localeCompare(b.firstMonth) || a.order - b.order);
  if (!xs.length) return '';
  const sub = x => x.kind === 'once' ? monthShort(x.firstMonth) : `${kindLabel(x)}, dal ${monthShort(x.firstMonth)}${x.endMonth ? ` al ${monthShort(x.endMonth)}` : ''}`;
  return `<details><summary>Tutte le entrate extra (${xs.length})</summary><ul class="list">${xs.map(x => `<li class="row" data-extra="${x.taskId}"><div class="grow"><b>${esc(x.name)}</b><small>${esc(sub(x))}</small></div><span class="amt">${formatEuro(x.amount)}</span></li>`).join('')}</ul></details>`;
}

function accumulationHtml(s) {
  const ids = [...new Set(s.buckets.map(b => b.taskId))];
  if (!ids.length) return '';
  const yr = s.month.slice(0, 4), jan = `${yr}-01`, dec = `${yr}-12`;
  const starts = Object.fromEntries(ids.map(id => [id, startOf(s.buckets, id)]));
  const earliest = Object.values(starts).sort()[0];
  const from = s.accMode === 'year' ? jan : earliest;
  const goals = Object.fromEntries(ids.map(id => [id, currentOf(s.buckets, id)?.goal || null]));
  const anyGoal = Object.values(goals).some(Boolean);
  // Una sola serie di mesi per tutti i calcoli: fino a fine anno, o 10 anni avanti se ci sono obiettivi.
  const end = anyGoal ? addMonths(s.month, 120) : (dec > s.month ? dec : s.month);
  const series = monthSeries(s, earliest < jan ? earliest : jan, end > dec ? end : dec);
  const acc = accumulate(series, from, s.month), fy = accumulate(series, from, dec);
  const active = new Set(currentVersions(s.buckets).filter(b => b.active).map(b => b.taskId));
  const shown = ids.filter(id => active.has(id) || acc.byBucket[id] || fy.byBucket[id])
    .sort((a, b) => latestOf(s.buckets, a).order - latestOf(s.buckets, b).order);
  if (!shown.length) return '';

  const row = id => {
    const b = latestOf(s.buckets, id), goal = goals[id], editable = currentOf(s.buckets, id);
    let goalHtml = '';
    if (goal) {
      const done = accumulate(series, starts[id], s.month).byBucket[id] || 0, pct = Math.min(100, Math.floor(done * 100 / goal));
      const eta = goalEta(series, id, goal, starts[id], s.month);
      const txt = eta.state === 'reached' ? `obiettivo di ${formatEuro(goal)} raggiunto`
        : eta.state === 'future' ? `${pct}% di ${formatEuro(goal)}, previsto a ${monthShort(eta.month)}`
        : `${pct}% di ${formatEuro(goal)}, non raggiunto entro 10 anni con le quote attuali`;
      goalHtml = `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div><small class="wrap">${txt}</small>`;
    }
    return `<li class="row"${editable ? ` data-bucket="${id}"` : ''}><div class="grow"><b>${esc(b.name)}</b><small>a fine ${yr}: ${formatEuro(fy.byBucket[id] || 0)}</small>${goalHtml}</div><span class="amt">${formatEuro(acc.byBucket[id] || 0)}</span></li>`;
  };
  return `<h3>Accumulo</h3>
    <div class="seg">${[['year', 'Da gennaio'], ['start', 'Dalla decorrenza']].map(([k, n]) => `<button data-acc="${k}" aria-pressed="${k === s.accMode}">${n}</button>`).join('')}</div>
    <ul class="list">${shown.map(row).join('')}</ul>
    <p class="sub">Totale accumulato ${formatEuro(acc.total)} fino a ${monthName(s.month)}, previsto a fine ${yr}: ${formatEuro(fy.total)}.${acc.skipped ? ` ${acc.skipped === 1 ? 'Un mese' : `${acc.skipped} mesi`} senza entrate non ${acc.skipped === 1 ? 'dà' : 'danno'} quote.` : ''}</p>
    ${anyGoal ? '<p class="sub">Gli obiettivi contano tutto l\'accumulo dalla decorrenza della voce.</p>' : ''}`;
}

// s = { month, expenses, payments, income, buckets, extras, accMode }
export function balanceHtml(s) {
  const m = computeMonth(s, s.month), v = monthView(s.expenses, s.payments, s.month);
  const head = nav(s, 1, monthName(s.month));
  if (!m.hasIncome) {
    return `${head}<p class="empty">Per questo mese non ci sono entrate: imposta lo stipendio o aggiungi un'entrata extra.</p>
      <div class="btns"><button class="btn pri" data-income="1">Imposta lo stipendio</button><button class="btn" data-addx="1">Entrata extra</button></div>${extrasList(s)}`;
  }
  const names = Object.fromEntries(m.rows.map(r => [r.taskId, r.name]));
  const xsub = x => `${kindLabel(x)}${x.directed ? `, destinata a ${names[x.bucketId]}` : x.bucketId ? ', voce non attiva: va nel residuo' : ''}`;
  const income = `<ul class="list">
      <li class="row" data-income="1"><div class="grow"><b>Stipendio</b><small>${m.hasSalary ? 'tocca per modificare' : 'non impostato, tocca per impostarlo'}</small></div><span class="amt">${m.hasSalary ? formatEuro(m.salary) : '–'}</span></li>
      ${m.extras.map(x => `<li class="row" data-extra="${x.taskId}"><div class="grow"><b>${esc(x.name)}</b><small class="wrap">${esc(xsub(x))}</small></div><span class="amt">${formatEuro(x.amount)}</span></li>`).join('')}
      ${m.extras.length ? `<li class="row tot"><div class="grow"><b>Totale entrate</b></div><span class="amt">${formatEuro(m.totalIncome)}</span></li>` : ''}
    </ul>
    <button class="lnk" data-addx="1">Aggiungi entrata extra</button>
    <ul class="list gap"><li class="row"><div class="grow"><b>Spese fisse del mese</b><small>media mensile ${formatEuro(v.monthlyAvg)}</small></div><span class="amt">−${formatEuro(m.expenses)}</span></li></ul>`;

  const base = m.distributable;
  const segs = m.rows.map((r, i) => r.amount > 0 ? `<i style="flex:${r.amount};background:${hue(i)}"></i>` : '').join('')
    + (m.unassigned > 0 ? `<i style="flex:${m.unassigned};background:var(--ln)"></i>` : '');
  const rows = m.rows.map((r, i) => `<li class="row" data-bucket="${r.taskId}"><div class="grow"><b><s class="dot" style="background:${hue(i)}"></s>${esc(r.name)}</b><small class="wrap">${modeLabel(r)}${r.direct ? `, più ${formatEuro(r.direct)} da entrate extra` : ''}</small></div><span class="amt">${formatEuro(r.amount)}</span></li>`).join('');
  const off = currentVersions(s.buckets).filter(b => !b.active);
  const msg = m.residual < 0 ? `<p class="sub neg">Le spese fisse superano le entrate di ${formatEuro(-m.residual)}.</p>`
    : m.deficit ? `<p class="sub neg">Le spese fisse superano le entrate non destinate di ${formatEuro(m.deficit)}: le quote del residuo sono a zero.</p>`
    : !m.rows.length ? '<p class="sub">Nessuna voce di destinazione: tocca + per ripartire il residuo.</p>'
    : m.over ? `<p class="sub neg">Assegnato ${formatEuro(m.assigned)} di ${formatEuro(m.residual)}: in eccesso di ${formatEuro(m.over)}.</p>`
    : `<p class="sub">Assegnato ${formatEuro(m.assigned)} di ${formatEuro(m.residual)}, non assegnato ${formatEuro(m.unassigned)}.</p>`;
  const note = m.directedTotal && m.rows.some(r => r.mode === 'percent') ? `<p class="sub">Le percentuali valgono sul residuo senza le entrate già destinate (${formatEuro(base > 0 ? base : 0)}).</p>` : '';

  return `${head}
    <section class="rem"><p class="sub">Rimane dopo le spese fisse</p><p class="big${m.residual < 0 ? ' neg' : ''}">${formatEuro(m.residual)}</p></section>
    <h3>Entrate</h3>${income}
    <h3>Ripartizione del residuo</h3>
    ${segs ? `<div class="bar" aria-hidden="true">${segs}</div>` : ''}${msg}${note}
    ${m.percentOver ? `<p class="sub neg">Le percentuali superano il 100% (${formatPercent(m.percentSum)}).</p>` : ''}
    ${rows ? `<ul class="list">${rows}</ul>` : ''}
    ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(b => `<li class="row" data-bucket="${b.taskId}"><div class="grow"><b>${esc(b.name)}</b><small>${modeLabel(b)}</small></div></li>`).join('')}</ul></details>` : ''}
    ${accumulationHtml(s)}
    ${extrasList(s)}
    <button id="addb" class="fab" aria-label="Nuova voce di destinazione">+</button>`;
}

// Vista Anno: 12 mesi con entrate, spese fisse e residuo. Tocca un mese per aprirne il bilancio.
export function yearHtml(s) {
  const yr = s.month.slice(0, 4), cur = monthKey(), series = monthSeries(s, `${yr}-01`, `${yr}-12`);
  const withInc = series.filter(m => m.hasIncome);
  const tIn = withInc.reduce((a, m) => a + m.totalIncome, 0), tExp = series.reduce((a, m) => a + m.expenses, 0);
  const tRem = withInc.reduce((a, m) => a + m.residual, 0);
  const label = mk => date(mk).toLocaleDateString('it-IT', { month: 'short' });
  const rows = series.map(m => `<tr data-goto="${m.mk}" class="${m.mk === cur ? 'cur' : ''}${m.hasIncome ? '' : ' none'}">
      <td>${label(m.mk)}</td><td>${m.hasIncome ? euro0(m.totalIncome) : '–'}</td><td>${euro0(m.expenses)}</td>
      <td class="${m.hasIncome && m.residual < 0 ? 'neg' : ''}">${m.hasIncome ? euro0(m.residual) : '–'}</td></tr>`).join('');
  return `${nav(s, 12, yr)}
    <section class="rem"><p class="sub">Rimane nell'anno</p><p class="big${tRem < 0 ? ' neg' : ''}">${formatEuro(tRem)}</p>
      <p class="sub">Entrate ${formatEuro(tIn)}, spese fisse ${formatEuro(tExp)}</p></section>
    <table class="yt"><thead><tr><th scope="col">Mese</th><th scope="col">Entrate</th><th scope="col">Spese</th><th scope="col">Rimane</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Totale</td><td>${euro0(tIn)}</td><td>${euro0(tExp)}</td><td class="${tRem < 0 ? 'neg' : ''}">${euro0(tRem)}</td></tr></tfoot></table>
    <p class="sub">Importi arrotondati all'euro. Tocca un mese per aprirne il bilancio.${withInc.length < 12 ? ` "Rimane" somma solo i mesi con entrate (${withInc.length} di 12).` : ''}</p>`;
}
