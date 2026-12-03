// Viste "Bilancio" e "Anno" del modulo Spese: solo HTML, i calcoli stanno in budget.js.
import { monthView, formatEuro, monthKey, addMonths } from './logic.js';
import { pendingDeposits, computeMonth, monthSeries, accumulate, depositsSum, spendableOf, goalStatus, latestOf, startOf, currentOf, formatPercent, actualMonth, yearActual } from './budget.js';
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
const pill = (text, tone = '') => `<span class="pill${tone ? ` ${tone}` : ''}">${text}</span>`;
// Voci "risparmio": tutte tranne "Il resto", che rappresenta lo spendibile liberamente.
const isSaving = (vs, id) => latestOf(vs, id)?.mode !== 'rest';

const nav = (step, label) => `<div class="mnav"><button data-nav="-${step}" aria-label="${step === 12 ? 'Anno precedente' : 'Mese precedente'}">‹</button><button id="today" class="cap" aria-label="Torna al periodo corrente">${label}</button><button data-nav="${step}" aria-label="${step === 12 ? 'Anno successivo' : 'Mese successivo'}">›</button></div>`;

// Elenco di tutte le entrate extra attive (anche di altri mesi), per poterle modificare da qualunque mese.
function extrasList(s) {
  const xs = currentVersions(s.extras).sort((a, b) => a.firstMonth.localeCompare(b.firstMonth) || a.order - b.order);
  if (!xs.length) return '';
  const sub = x => x.kind === 'once' ? monthShort(x.firstMonth) : `${kindLabel(x)}, dal ${monthShort(x.firstMonth)}${x.endMonth ? ` al ${monthShort(x.endMonth)}` : ''}`;
  return `<details><summary>Tutte le entrate extra (${xs.length})</summary><ul class="list">${xs.map(x => `<li class="row" data-extra="${x.taskId}"><div class="grow"><b>${esc(x.name)}</b><small>${esc(sub(x))}</small></div><span class="amt">${formatEuro(x.amount)}</span></li>`).join('')}</ul></details>`;
}

function accumulationHtml(s) {
  const ids = [...new Set(s.buckets.map(b => b.taskId))].filter(id => isSaving(s.buckets, id));
  const rests = currentVersions(s.buckets).filter(b => b.mode === 'rest' && b.active);
  const restRows = rests.map(b => `<li class="row" data-bucket="${b.taskId}" role="button"><div class="grow"><b>${esc(b.name)}</b><small class="wrap">il resto: confluisce nello spendibile liberamente</small></div><span class="amt col">${pill('Spendibile')}</span><span class="chev" aria-hidden="true">›</span></li>`).join('');
  const hint = '<p class="sub">Tocca una voce per modificarne quota, obiettivo o decorrenza.</p>';
  if (!ids.length) return restRows ? `<h3>Accumulo</h3><ul class="list">${restRows}</ul>${hint}` : '';
  const yr = s.month.slice(0, 4), jan = `${yr}-01`, dec = `${yr}-12`;
  const starts = Object.fromEntries(ids.map(id => [id, startOf(s.buckets, id)]));
  const earliest = Object.values(starts).sort()[0];
  const from = s.accMode === 'year' ? jan : earliest;
  const goals = Object.fromEntries(ids.map(id => [id, currentOf(s.buckets, id)?.goal || null]));
  const anyGoal = Object.values(goals).some(Boolean);
  // Una sola serie di mesi per tutti i calcoli: fino a fine anno, o 10 anni avanti se ci sono obiettivi.
  const end = anyGoal ? addMonths(s.month, 120) : (dec > s.month ? dec : s.month);
  const series = monthSeries(s, earliest < jan ? earliest : jan, end > dec ? end : dec);
  const plan = accumulate(series, from, s.month), fy = accumulate(series, from, dec), paid = depositsSum(s.deposits, from, s.month);
  const active = new Set(currentVersions(s.buckets).filter(b => b.active).map(b => b.taskId));
  const shown = ids.filter(id => active.has(id) || plan.byBucket[id] || paid.byBucket[id])
    .sort((a, b) => latestOf(s.buckets, a).order - latestOf(s.buckets, b).order);
  if (!shown.length) return restRows ? `<h3>Accumulo</h3><ul class="list">${restRows}</ul>${hint}` : '';
  // Totali solo sulle voci risparmio ("Il resto" è lo spendibile, non un accumulo).
  const tot = o => ids.reduce((a, id) => a + (o.byBucket[id] || 0), 0);

  const row = id => {
    const b = latestOf(s.buckets, id), goal = goals[id], editable = currentOf(s.buckets, id);
    let sub = `<small class="wrap">previsto ${formatEuro(plan.byBucket[id] || 0)}, a fine ${yr} ${formatEuro(fy.byBucket[id] || 0)}</small>`;
    let goalHtml = '';
    if (goal) {
      const g = goalStatus(series, s.deposits, id, goal, starts[id], s.month), pct = Math.min(100, Math.floor(g.done * 100 / goal));
      if (g.state === 'reached') sub = ''; // traguardo raggiunto: resta solo l'etichetta pulita
      goalHtml = g.state === 'reached'
        ? `<div class="pills">${pill(`Obiettivo di ${euro0(goal)} raggiunto a ${monthShort(g.month)}`, 'ok')}</div>`
        : `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
          <small class="wrap">Obiettivo ${formatEuro(goal)}: versato ${pct}%, ${g.state === 'future' ? `previsto a ${monthShort(g.month)}` : 'non raggiunto entro 10 anni con le quote attuali'}</small>`;
    }
    return `<li class="row"${editable ? ` data-bucket="${id}" role="button"` : ''}><div class="grow"><b>${esc(b.name)}</b>${sub}${goalHtml}</div>
      <span class="amt col"><span>${formatEuro(paid.byBucket[id] || 0)}</span><small>versato</small></span>${editable ? '<span class="chev" aria-hidden="true">›</span>' : ''}</li>`;
  };
  return `<h3>Accumulo</h3>
    <div class="seg">${[['year', 'Da gennaio'], ['start', 'Dalla decorrenza']].map(([k, n]) => `<button data-acc="${k}" aria-pressed="${k === s.accMode}">${n}</button>`).join('')}</div>
    <ul class="list">${shown.map(row).join('')}${restRows}</ul>${hint}
    <p class="sub">Fino a ${monthName(s.month)}: versato ${formatEuro(tot(paid))}, previsto ${formatEuro(tot(plan))}. A fine ${yr} previsti ${formatEuro(tot(fy))}.${plan.skipped ? ` ${plan.skipped === 1 ? 'Un mese' : `${plan.skipped} mesi`} senza entrate non ${plan.skipped === 1 ? 'dà' : 'danno'} quote.` : ''}</p>
    ${anyGoal ? '<p class="sub">Gli obiettivi contano il versato dalla decorrenza della voce. Raggiunto il traguardo, l\'accumulo continua.</p>' : ''}`;
}

// s = { month, expenses, payments, income, buckets, extras, deposits, accMode }
export function balanceHtml(s) {
  const m = computeMonth(s, s.month), v = monthView(s.expenses, s.payments, s.month, undefined, { spends: s.spends });
  const cur = monthKey(), isCur = s.month === cur, future = s.month > cur;
  // Consuntivo del mese: scalano solo le spese spuntate "Pagata" e le quote spuntate "Versato".
  const a = actualMonth(s, s.month);
  const head = nav(1, monthName(s.month));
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
    <ul class="list gap">${future
      ? `<li class="row"><div class="grow"><b>Spese fisse previste</b><small>media mensile ${formatEuro(v.monthlyAvg)}</small></div><span class="amt">−${formatEuro(m.expenses)}</span></li>`
      : `<li class="row"><div class="grow"><b>Spese fisse pagate</b><small class="wrap">${a.toPay ? `previste ${formatEuro(a.expenses)}, ancora da pagare ${formatEuro(a.toPay)}` : 'tutte pagate'}</small></div><span class="amt">−${formatEuro(a.paid)}</span></li>`}</ul>`;

  // Ripartizione: le voci risparmio hanno la spunta "Versato"; il resto confluisce nello spendibile.
  const sp = spendableOf(m), deps = new Map(s.deposits.filter(d => d.month === s.month).map(d => [d.taskId, d]));
  const segs = sp.saves.map((r, i) => r.amount > 0 ? `<i style="flex:${r.amount};background:${hue(i)}"></i>` : '').join('')
    + (sp.amount > 0 && !m.over ? `<i class="spendseg" style="flex:${sp.amount}"></i>` : '');
  const saveRow = (r, i) => {
    const d = deps.get(r.taskId), canCheck = !future && (d || r.amount > 0);
    const details = [modeLabel(r), r.direct ? `più ${formatEuro(r.direct)} da entrate extra` : '', d && d.amount !== r.amount ? `previsto ora ${formatEuro(r.amount)}` : ''].filter(Boolean).join(', ');
    const amount = d ? d.amount : r.amount;
    const state = future ? pill('Previsto') : d ? pill('Versato', 'ok') : pill('Da versare');
    return `<li class="row${d ? ' done-dep' : ''}${canCheck ? ' tap' : ''}"${canCheck ? ` data-dep="${r.taskId}"` : ''}>
      <button class="chk${d ? ' on' : ''}"${canCheck ? ` data-dep="${r.taskId}"` : ' disabled'} aria-label="${d ? 'Annulla versamento' : 'Segna versato'}: ${esc(r.name)}">${d ? '✓' : ''}</button>
      <div class="grow"><b><s class="dot" style="background:${hue(i)}"></s>${esc(r.name)}</b><small class="wrap">${details}</small></div>
      <span class="amt col"><span>${formatEuro(amount)}</span>${state}</span></li>`;
  };
  const doneSaves = sp.saves.filter(r => deps.has(r.taskId));
  const paidTotal = doneSaves.reduce((a, r) => a + deps.get(r.taskId).amount, 0);
  const pend = future ? [] : pendingDeposits(s, s.month);
  const bulkDep = pend.length > 1 ? `<button class="bulk" data-depall="1">Segna tutte versate <span>${pend.length} quote, ${formatEuro(pend.reduce((t, r) => t + r.amount, 0))}</span></button>` : '';
  const depSummary = sp.saves.length && !future
    ? `<p class="sub">Versato ${formatEuro(paidTotal)} di ${formatEuro(sp.savesTotal)}, ${doneSaves.length} ${doneSaves.length === 1 ? 'voce' : 'voci'} su ${sp.saves.length}.</p>
      <p class="sub">Tocca una voce per segnarla versata o annullare. Le voci si modificano dall'Accumulo.</p>` : '';

  const open = [a.toPay ? `da pagare ${formatEuro(a.toPay)}` : '', a.toDeposit ? `da versare ${formatEuro(a.toDeposit)}` : ''].filter(Boolean).join(', ');
  const spend = future
    ? `<div class="spend mute" role="status"><p>Spendibile previsto a ${monthName(s.month)}</p><b class="${a.plannedSpendable < 0 ? 'neg' : ''}">${formatEuro(a.plannedSpendable)}</b>
        <small>Mese futuro: diventa reale man mano che spunti spese e versamenti.</small></div>`
    : `<div class="spend${isCur ? '' : ' mute'}${a.spendable < 0 ? ' bad' : ''}" role="status">
        <p>${isCur ? 'Spendibile liberamente questo mese' : `Spendibile liberamente a ${monthName(s.month)}`}</p><b>${formatEuro(a.spendable)}</b>
        <small>${open ? `Ancora aperti: ${open}. Pagando e versando tutto resterebbero ${formatEuro(a.plannedSpendable)}.` : 'Spese pagate e quote versate: questo è il disponibile reale.'}</small></div>`;
  const rimane = future
    ? `<section class="rem"><p class="sub">Rimane dopo le spese fisse (previsto)</p><p class="big${a.plannedRimane < 0 ? ' neg' : ''}">${formatEuro(a.plannedRimane)}</p></section>`
    : `<section class="rem"><p class="sub">Rimane dopo le spese pagate</p><p class="big${a.rimane < 0 ? ' neg' : ''}">${formatEuro(a.rimane)}</p>
        ${a.toPay ? `<p class="sub">Pagando anche le spese aperte: ${formatEuro(a.plannedRimane)}</p>` : ''}</section>`;
  const over = m.over ? `<p class="sub neg">Le quote superano il residuo previsto di ${formatEuro(m.over)}: riduci una quota.</p>` : '';
  const warn = m.residual < 0 ? `<p class="sub neg">Le spese fisse superano le entrate di ${formatEuro(-m.residual)}.</p>`
    : m.deficit ? `<p class="sub neg">Le spese fisse superano le entrate non destinate di ${formatEuro(m.deficit)}: le quote del residuo sono a zero.</p>` : '';
  const note = m.directedTotal && m.rows.some(r => r.mode === 'percent') ? `<p class="sub">Le percentuali valgono sul residuo senza le entrate già destinate (${formatEuro(Math.max(m.distributable, 0))}).</p>` : '';
  const off = currentVersions(s.buckets).filter(b => !b.active);

  return `${head}
    ${spend}
    ${rimane}
    <h3>Entrate</h3>${income}
    <h3>Ripartizione del residuo</h3>
    <p class="sub">Quote del piano mensile: scalano dal disponibile solo quando le spunti come versate.</p>
    ${segs ? `<div class="bar" aria-hidden="true">${segs}</div>` : ''}${warn}${over}
    ${m.percentOver ? `<p class="sub neg">Le percentuali superano il 100% (${formatPercent(m.percentSum)}).</p>` : ''}
    ${sp.saves.length ? `<ul class="list">${sp.saves.map(saveRow).join('')}</ul>${bulkDep}${depSummary}${note}`
      : '<p class="sub">Nessuna voce di risparmio: tocca + per crearne una, ad esempio un fondo emergenza.</p>'}
    ${accumulationHtml(s)}
    ${off.length ? `<details><summary>Voci sospese (${off.length})</summary><ul class="list">${off.map(b => `<li class="row" data-bucket="${b.taskId}"><div class="grow"><b>${esc(b.name)}</b><small>${modeLabel(b)}, tocca per riattivarla o modificarla</small></div></li>`).join('')}</ul></details>` : ''}
    ${extrasList(s)}
    <button id="addb" class="fab" aria-label="Nuova voce di destinazione">+</button>`;
}

// Vista Anno: consuntivo reale mese per mese (solo spunte) e versato per voce. Tocca un mese per aprirne il bilancio.
export function yearHtml(s) {
  const yr = s.month.slice(0, 4), cur = monthKey(), y = yearActual(s, yr, cur), t = y.tot;
  const label = mk => date(mk).toLocaleDateString('it-IT', { month: 'short' });
  const cell = (n, neg = false) => `<td class="${neg && n < 0 ? 'neg' : ''}">${euro0(n)}</td>`;
  const rows = y.rows.map(r => r.future
    ? `<tr data-goto="${r.mk}" class="none"><td>${label(r.mk)}</td><td>${r.income ? euro0(r.income) : '–'}</td><td>–</td><td>–</td><td>–</td></tr>`
    : r.active
      ? `<tr data-goto="${r.mk}" class="${r.mk === cur ? 'cur' : ''}"><td>${label(r.mk)}</td>${cell(r.income)}${cell(r.paid)}${cell(r.deposited)}${cell(r.spendable, true)}</tr>`
      : `<tr data-goto="${r.mk}" class="none"><td>${label(r.mk)}</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>`).join('');
  // Versato reale per voce: totale dell'anno e dettaglio dei mesi (si apre con un tocco).
  const ids = Object.keys(y.byBucket).sort((a, b) => (latestOf(s.buckets, a)?.order ?? 0) - (latestOf(s.buckets, b)?.order ?? 0));
  const months = Array.from({ length: 12 }, (_, i) => `${yr}-${String(i + 1).padStart(2, '0')}`);
  const perBucket = ids.length ? `<h3>Versato per voce</h3><div class="vlist">${ids.map(id => {
    const b = y.byBucket[id], name = latestOf(s.buckets, id)?.name || 'Voce eliminata';
    return `<details class="vv"><summary><span>${esc(name)}</span><b>${formatEuro(b.total)}</b></summary>
      <div class="vgrid">${months.map(mk => `<span class="${b.months[mk] ? '' : 'none'}"><em>${label(mk)}</em>${b.months[mk] ? euro0(b.months[mk]) : '–'}</span>`).join('')}</div></details>`;
  }).join('')}</div>` : '';
  return `${nav(12, yr)}
    <section class="rem"><p class="sub">Spendibile liberamente reale nell'anno</p><p class="big${t.spendable < 0 ? ' neg' : ''}">${formatEuro(t.spendable)}</p>
      <p class="sub">Entrate ${formatEuro(t.income)}, spese pagate ${formatEuro(t.paid)}, versato ${formatEuro(t.deposited)}.</p></section>
    <table class="yt y5"><thead><tr><th scope="col">Mese</th><th scope="col">Entrate</th><th scope="col">Pagate</th><th scope="col">Versato</th><th scope="col">Libero</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Totale</td>${cell(t.income)}${cell(t.paid)}${cell(t.deposited)}${cell(t.spendable, true)}</tr></tfoot></table>
    <p class="sub">Contano solo le spese spuntate come pagate e le quote spuntate come versate. "Libero" = entrate − pagate − versato. Importi arrotondati all'euro${yr === cur.slice(0, 4) ? '; i mesi futuri mostrano solo le entrate previste' : ''}. Tocca un mese per aprirne il bilancio.</p>
    ${perBucket}`;
}
