"use strict";

function parseISODate(s) { if (!s) return null; const d = new Date(s + "T00:00:00"); return isNaN(d) ? null : d; }

function occurrenciasSemana(dia) {
  const now = new Date();
  const year = now.getFullYear(), month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) { if (new Date(year, month, d).getDay() === dia) count++; }
  return count;
}

function semanaOcurrenciasEsteMes() {
  const last = parseISODate(state.ultimoPago);
  if (!last) return 0;
  return occurrenciasSemana(last.getDay());
}

function ingresosEsteMes() {
  const mk = monthKey();
  return state.ingresosLog.filter((x) => x.month === mk);
}

function expectedPagosEsteMes() {
  if (state.payFrequency === "quincenal") return 2;
  if (state.payFrequency === "semanal") { const n = semanaOcurrenciasEsteMes(); return n > 0 ? n : 4; }
  return 1;
}

function ingresoActivo() {
  if (state.localTxs && state.localTxs.length > 0) {
    const mk = monthKey();
    const ingresosBanco = state.localTxs.filter((tx) => toNum(tx.monto) > 0 && String(tx.fecha).slice(0, 7) === mk);
    if (ingresosBanco.length > 0) return ingresosBanco.reduce((a, tx) => a + toNum(tx.monto), 0);
  }
  if (state.payFrequency === "mensual") return toNum(state.ingreso);
  return ingresosEsteMes().reduce((a, x) => a + toNum(x.monto), 0);
}

function proximosPagos() {
  const items = [];
  state.loans.forEach((l) => {
    if (toNum(l.saldoTotal) <= 0 || toNum(l.montoPago) <= 0) return;
    const np = nextGenericPayInfo(l.ultimoPago, l.frecuencia);
    if (np) items.push({ nombre: l.nombre || t("loanNombrePh"), monto: toNum(l.montoPago), fecha: np.date, diffDays: np.diffDays });
  });
  localCreditCards().forEach((c) => {
    if (c.liab_fecha_limite) {
      const d = new Date(c.liab_fecha_limite);
      const now = new Date(); now.setHours(0, 0, 0, 0);
      items.push({ nombre: c.name || t("cardNombrePh"), monto: toNum(c.liab_pago_minimo) || toNum(c.balance_current), fecha: d, diffDays: Math.round((d - now) / 86400000) });
    }
  });
  items.sort((a, b) => a.fecha - b.fecha);
  return items;
}

function agruparPorMes(transacciones) {
  const grupos = {};
  transacciones.forEach((tx) => {
    const mk = String(tx.fecha).slice(0, 7);
    if (!grupos[mk]) grupos[mk] = [];
    grupos[mk].push(tx);
  });
  Object.keys(grupos).forEach((mk) => { grupos[mk].sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || ""))); });
  return Object.keys(grupos).sort((a, b) => (a < b ? 1 : -1)).map((mk) => ({ monthKey: mk, label: monthLabel(mk), items: grupos[mk] }));
}

function nextGenericPayInfo(ultimoPagoStr, frecuencia) {
  const last = parseISODate(ultimoPagoStr);
  if (!last) return null;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  let next = new Date(last);
  if (frecuencia === "mensual") {
    while (next < now) next.setMonth(next.getMonth() + 1);
  } else {
    const interval = frecuencia === "semanal" ? 7 : 15;
    while (next < now) next.setDate(next.getDate() + interval);
  }
  const diffDays = Math.round((next - now) / 86400000);
  return { date: next, diffDays };
}

function nextPayInfo() {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const ajuste = parseISODate(state.proximoPagoAjuste);
  if (ajuste && ajuste >= now) {
    return { date: ajuste, diffDays: Math.round((ajuste - now) / 86400000), ajustado: true };
  }
  return nextGenericPayInfo(state.ultimoPago, state.payFrequency);
}

function formatDate(d) { return d.toLocaleDateString(LANG === "es" ? "es-ES" : "en-US", { day: "numeric", month: "short" }); }

function diasLabel(n) { if (n === 0) return t("hoy"); if (n === 1) return t("manana"); return t("enDias")(n); }

function computeSaludCreditoEstimada() {
  const cloudCards = localCreditCards().filter((c) => toNum(c.balance_limit) > 0);
  const manualCards = state.cards.filter((c) => toNum(c.limite) > 0);
  const todas = cloudCards.map((c) => Math.min((toNum(c.balance_current) / toNum(c.balance_limit)) * 100, 100))
    .concat(manualCards.map((c) => Math.min((toNum(c.saldo) / toNum(c.limite)) * 100, 100)));
  if (todas.length === 0) return null;

  const usoPromedio = todas.reduce((a, u) => a + u, 0) / todas.length;
  const scoreUso = Math.max(0, 100 - usoPromedio);

  const fijos = state.subs.filter((sub) => sub.merchantKey);
  const fijosPagados = fijos.filter((gf) => gastoFijoPagadoEsteMes(gf)).length;
  const scorePagos = fijos.length > 0 ? (fijosPagados / fijos.length) * 100 : 100;

  const scoreFinal = Math.round(scoreUso * 0.6 + scorePagos * 0.4);
  return { scoreFinal, usoPromedio, scorePagos, fijosPagados, fijosTotal: fijos.length };
}

function listaDeudas() {
  const deudas = [];
  state.cards.filter((c) => toNum(c.saldo) > 0).forEach((c) => {
    deudas.push({ id: "m-" + c.id, nombre: c.nombre || t("cardNombrePh"), saldo: toNum(c.saldo), apr: toNum(c.apr) || 0, pagoMinimo: toNum(c.minimo) || Math.max(toNum(c.saldo) * 0.02, 25) });
  });
  localCreditCards().forEach((c) => {
    if (toNum(c.balance_current) <= 0) return;
    deudas.push({ id: "c-" + c.account_id, nombre: (c.name || t("cardNombrePh")) + (c.mask ? " ****" + c.mask : ""), saldo: toNum(c.balance_current), apr: toNum(c.liab_apr) || 0, pagoMinimo: toNum(c.liab_pago_minimo) || Math.max(toNum(c.balance_current) * 0.02, 25) });
  });
  state.loans.filter((l) => toNum(l.saldoTotal) > 0).forEach((l) => {
    deudas.push({ id: "l-" + l.id, nombre: l.nombre || t("loanNombrePh"), saldo: toNum(l.saldoTotal), apr: toNum(l.tasa) || 0, pagoMinimo: toNum(l.montoPago) || 0 });
  });
  return deudas;
}

function computePlanDePago(strategy, extra) {
  const deudas = listaDeudas().map((d) => Object.assign({}, d, { saldoRestante: d.saldo, pagada: false, mesesParaPagar: null }));
  if (deudas.length === 0) return null;
  const orden = deudas.slice().sort((a, b) => strategy === "avalancha" ? b.apr - a.apr : a.saldo - b.saldo);
  const totalMinimos = deudas.reduce((a, d) => a + d.pagoMinimo, 0);
  let mes = 0;
  let totalInteresPagado = 0;
  const MAX_MESES = 600; // limite de seguridad (50 anios) para evitar loop infinito si los pagos no alcanzan
  while (orden.some((d) => !d.pagada) && mes < MAX_MESES) {
    mes++;
    let extraDisponible = extra;
    orden.forEach((d) => {
      if (d.pagada) return;
      const interesMes = d.saldoRestante * (d.apr / 100 / 12);
      totalInteresPagado += interesMes;
      d.saldoRestante += interesMes;
    });
    orden.forEach((d) => {
      if (d.pagada) return;
      const esObjetivo = orden.find((x) => !x.pagada) === d;
      let pago = d.pagoMinimo;
      if (esObjetivo) pago += extraDisponible;
      pago = Math.min(pago, d.saldoRestante);
      d.saldoRestante -= pago;
      if (d.saldoRestante <= 0.5) { d.saldoRestante = 0; d.pagada = true; d.mesesParaPagar = mes; }
    });
  }
  return { orden, mesesTotales: mes >= MAX_MESES ? null : mes, totalInteresPagado, totalMinimos };
}

function localCreditCards() {
  return state.localAccounts.filter((a) => a.type === "credit");
}

function computeTotals() {
  const ingresoEfectivo = ingresoActivo();
  const totalSubs = state.subs.reduce((a, s) => a + toNum(s.monto), 0);
  const cloudCards = localCreditCards();
  const totalMinimosCloud = cloudCards.reduce((a, c) => { const liab = c.liab_apr != null || c.liab_pago_minimo != null ? { apr: c.liab_apr, pago_minimo: c.liab_pago_minimo } : null; return a + (liab && liab.pago_minimo ? toNum(liab.pago_minimo) : 0); }, 0);
  const totalMinimos = state.cards.reduce((a, c) => a + toNum(c.minimo), 0) + totalMinimosCloud;
  const totalPrestamos = state.loans.reduce((a, l) => a + (toNum(l.saldoTotal) > 0 ? toNum(l.montoPago) : 0), 0);
  const totalDeudaCloud = cloudCards.reduce((a, c) => a + toNum(c.balance_current), 0);
  const totalDeuda = state.cards.reduce((a, c) => a + toNum(c.saldo), 0) + totalDeudaCloud;
  const cardsConLimite = state.cards.filter((c) => toNum(c.limite) > 0);
  const cloudCardsConLimite = cloudCards.filter((c) => toNum(c.balance_limit) > 0);
  const creditoDisponible = cardsConLimite.reduce((a, c) => a + Math.max(toNum(c.limite) - toNum(c.saldo), 0), 0)
    + cloudCardsConLimite.reduce((a, c) => a + Math.max(toNum(c.balance_limit) - toNum(c.balance_current), 0), 0);
  const disponibleBruto = ingresoEfectivo - totalSubs - totalPrestamos;
  const ratioComprometido = ingresoEfectivo > 0 ? (totalSubs + totalPrestamos + totalMinimos) / ingresoEfectivo : (totalSubs + totalPrestamos + totalMinimos > 0 ? 1.5 : 0);
  const insuficienteLive = disponibleBruto - totalMinimos < 0;
  const liveStatus = statusFromRatio(ratioComprometido, insuficienteLive);
  return { ingresoEfectivo, totalSubs, totalMinimos, totalPrestamos, totalDeuda, cardsConLimite, cloudCardsConLimite, creditoDisponible, disponibleBruto, ratioComprometido, liveStatus };
}

/* v193: "Total a pagar este mes" de Pagos. Es solo visual: no cambia computeTotals
   ("Disponible este mes" sigue siendo ingreso - pagos fijos - cuotas) ni guarda nada.
   Usa los estados que ya existen: sub.pagadoMes, loan.ultimoPago / pagosRealizados
   y los pagos registrados a cada tarjeta (movimientos con tarjeta_id). */
function nombreNormalizado(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}
function pagadoATarjetaEsteMes(cardId) {
  const mk = monthKey();
  return (state.localTxs || []).filter((tx) => tx && tx.tarjeta_id && tx.tarjeta_id === cardId && String(tx.fecha || "").slice(0, 7) === mk)
    .reduce((a, tx) => a + Math.abs(toNum(tx.monto)), 0);
}
function cuotaPagadaEsteMes(l) {
  const mk = monthKey();
  if (String(l.ultimoPago || "").slice(0, 7) === mk) return true;
  return Array.isArray(l.pagosRealizados) && l.pagosRealizados.some((p) => p && String(p.fecha || "").slice(0, 7) === mk);
}
function resumenPagosDelMes(subs) {
  const r2 = (n) => Math.round(n * 100) / 100;
  const mk = monthKey();
  const loans = (state.loans || []).filter((l) => toNum(l.montoPago) > 0 && (toNum(l.saldoTotal) > 0 || cuotaPagadaEsteMes(l)));
  const cards = localCreditCards().filter((c) => toNum(c.liab_pago_minimo) > 0 && (toNum(c.balance_current) > 0 || pagadoATarjetaEsteMes(c.account_id) > 0));
  // Un pago fijo con el mismo nombre que un préstamo o una tarjeta no se suma dos veces.
  const nombresDeuda = {};
  loans.forEach((l) => { const k = nombreNormalizado(l.nombre); if (k) nombresDeuda[k] = l.nombre; });
  cards.forEach((c) => { const k = nombreNormalizado(c.name); if (k) nombresDeuda[k] = c.name; });
  const repetidos = [];
  const fijos = (subs || []).filter((s) => {
    const k = nombreNormalizado(s.nombre);
    if (k && nombresDeuda[k] && toNum(s.monto) > 0) { repetidos.push(s.nombre); return false; }
    return true;
  });
  const linea = (items) => {
    const total = r2(items.reduce((a, x) => a + x.monto, 0));
    const pendiente = r2(items.reduce((a, x) => a + x.pendiente, 0));
    return { total, pendiente, pagado: r2(total - pendiente), items };
  };
  const lineaFijos = linea(fijos.map((s) => {
    const monto = Math.max(toNum(s.monto), 0);
    return { nombre: s.nombre, monto, pendiente: s.pagadoMes === mk ? 0 : monto };
  }));
  const lineaCuotas = linea(loans.map((l) => {
    const monto = Math.max(toNum(l.montoPago), 0);
    return { nombre: l.nombre || t("loanNombrePh"), monto, pendiente: cuotaPagadaEsteMes(l) ? 0 : monto };
  }));
  const lineaMinimos = linea(cards.map((c) => {
    const monto = Math.max(toNum(c.liab_pago_minimo), 0);
    const pagado = pagadoATarjetaEsteMes(c.account_id);
    return { nombre: c.name || t("cardNombrePh"), monto, pendiente: Math.max(monto - pagado, 0) };
  }));
  const total = r2(lineaFijos.total + lineaCuotas.total + lineaMinimos.total);
  const pendiente = r2(lineaFijos.pendiente + lineaCuotas.pendiente + lineaMinimos.pendiente);
  return { fijos: lineaFijos, cuotas: lineaCuotas, minimos: lineaMinimos, total, pendiente, pagado: r2(total - pendiente), repetidos };
}

function computeResultado(t2) {
  const restoTrasMinimos = t2.disponibleBruto - t2.totalMinimos;
  if (restoTrasMinimos < 0) return { insuficiente: true, faltante: Math.abs(restoTrasMinimos) };

  // El porcentaje elegido siempre manda. El objetivo cambia las recomendaciones,
  // pero nunca anula los botones ni la barra de ahorro.
  const effectiveRate = Math.max(0, Math.min(100, toNum(state.savingsRate)));

  const ahorroCrudo = restoTrasMinimos * (effectiveRate / 100);
  const ahorro = Math.round(ahorroCrudo / 10) * 10;
  let extraParaTarjetas = Math.round((restoTrasMinimos - ahorro) * 100) / 100;
  if (extraParaTarjetas < 0) extraParaTarjetas = 0;

  const ordenBase = state.cards
    .map((c) => ({ ...c, saldo: toNum(c.saldo), apr: toNum(c.apr), minimo: toNum(c.minimo), limite: toNum(c.limite) }))
    .filter((c) => c.saldo > 0 || c.minimo > 0 || c.nombre);
  const ordenAvalancha = state.objetivo === "credito"
    ? ordenBase.sort((a, b) => (b.limite > 0 ? b.saldo / b.limite : b.apr / 100) - (a.limite > 0 ? a.saldo / a.limite : a.apr / 100))
    : ordenBase.sort((a, b) => b.apr - a.apr);

  let restante = extraParaTarjetas;
  const asignaciones = ordenAvalancha.map((c) => {
    const espacio = Math.max(c.saldo - c.minimo, 0);
    const pagoExtra = Math.min(restante, espacio);
    restante = Math.round((restante - pagoExtra) * 100) / 100;
    return Object.assign({}, c, { pagoExtra, pagoTotal: Math.round((c.minimo + pagoExtra) * 100) / 100 });
  });
  const ahorroFinal = Math.round((ahorro + restante) / 10) * 10;
  return { insuficiente: false, ahorro: ahorroFinal, asignaciones };
}

/* Calculadora de deudas: compara pagar solo minimos vs con extra y sugiere cuanto agregar */
function computeComparativaDeuda(strategy, extra) {
  const base = computePlanDePago(strategy, 0);
  const conExtra = computePlanDePago(strategy, extra);
  if (!base || !conExtra) return null;
  const deudas = listaDeudas();
  const totalSaldo = deudas.reduce((a, d) => a + d.saldo, 0);
  const sinApr = deudas.filter((d) => !d.apr || d.apr <= 0).length;

  // Sugerencia de cuanto extra conviene poner
  let sugerencia = null;
  const nuncaTermina = !base.mesesTotales;
  const objetivo = nuncaTermina ? 36 : Math.max(Math.round(base.mesesTotales * 0.6), 3);
  if (nuncaTermina || base.mesesTotales > 6) {
    for (let e = 25; e <= 2000; e += 25) {
      const p = computePlanDePago(strategy, e);
      if (p && p.mesesTotales && p.mesesTotales <= objetivo) {
        sugerencia = { extra: e, meses: p.mesesTotales, ahorro: nuncaTermina ? 0 : base.totalInteresPagado - p.totalInteresPagado };
        break;
      }
    }
  }
  return {
    totalSaldo, sinApr, nuncaTermina,
    baseMeses: base.mesesTotales, baseInteres: base.totalInteresPagado,
    meses: conExtra.mesesTotales, interes: conExtra.totalInteresPagado,
    totalAPagar: totalSaldo + conExtra.totalInteresPagado,
    mesesAhorrados: base.mesesTotales && conExtra.mesesTotales ? base.mesesTotales - conExtra.mesesTotales : 0,
    interesAhorrado: base.totalInteresPagado - conExtra.totalInteresPagado,
    pagoMensual: conExtra.totalMinimos + toNum(extra),
    orden: conExtra.orden,
    sugerencia,
  };
}

/* Fecha en que quedaria libre de deudas, a partir de hoy + N meses */
function fechaLibre(meses) {
  if (!meses) return null;
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + meses);
  return d.toLocaleDateString(LANG === "es" ? "es-ES" : "en-US", { month: "long", year: "numeric" });
}


/* Proyeccion de amortizacion real: separa interes y principal por cuota. */
function loanProjection(loan, extraPayment) {
  const saldoInicial = Math.max(toNum(loan && loan.saldoTotal), 0);
  const pagoBase = Math.max(toNum(loan && loan.montoPago), 0);
  const extra = Math.max(toNum(extraPayment), 0);
  const pago = pagoBase + extra;
  const apr = Math.max(toNum(loan && loan.tasa), 0) / 100;
  const frecuencia = (loan && loan.frecuencia) || "mensual";
  const periodosAno = frecuencia === "semanal" ? 52 : frecuencia === "quincenal" ? 26 : 12;
  const tasaPeriodo = apr / periodosAno;
  let saldo = saldoInicial;
  let interesTotal = 0;
  let totalPagado = 0;
  let periodos = 0;
  let imposible = false;
  const maxPeriodos = periodosAno * 100;

  if (saldo <= 0) return { periodos: 0, interesTotal: 0, totalPagado: 0, pago: pago, imposible: false, fechaFinal: null };
  if (pago <= 0) return { periodos: 0, interesTotal: 0, totalPagado: 0, pago: pago, imposible: true, fechaFinal: null };

  while (saldo > 0.005 && periodos < maxPeriodos) {
    const interes = saldo * tasaPeriodo;
    if (pago <= interes && saldo > pago) { imposible = true; break; }
    const cuota = Math.min(pago, saldo + interes);
    const principal = Math.max(cuota - interes, 0);
    saldo = Math.max(saldo - principal, 0);
    interesTotal += interes;
    totalPagado += cuota;
    periodos++;
  }
  if (periodos >= maxPeriodos && saldo > 0.005) imposible = true;

  let fechaFinal = null;
  if (!imposible && periodos > 0) {
    fechaFinal = new Date();
    if (frecuencia === "mensual") fechaFinal.setMonth(fechaFinal.getMonth() + periodos);
    else fechaFinal.setDate(fechaFinal.getDate() + periodos * (frecuencia === "semanal" ? 7 : 15));
  }
  return { periodos, interesTotal, totalPagado, pago, imposible, fechaFinal };
}

function applyLoanPayment(loan, amount, paymentDate) {
  const saldo = Math.max(toNum(loan.saldoTotal), 0);
  const monto = Math.max(toNum(amount), 0);
  const frecuencia = loan.frecuencia || "mensual";
  const periodosAno = frecuencia === "semanal" ? 52 : frecuencia === "quincenal" ? 26 : 12;
  const interes = saldo * (Math.max(toNum(loan.tasa), 0) / 100 / periodosAno);
  const aplicado = Math.min(monto, saldo + interes);
  const principal = Math.max(Math.min(aplicado - interes, saldo), 0);
  loan.saldoTotal = String(Math.max(saldo - principal, 0));
  loan.ultimoPago = paymentDate || dateKeyOf(new Date());
  if (!Array.isArray(loan.pagosRealizados)) loan.pagosRealizados = [];
  loan.pagosRealizados.unshift({
    id: uid(), fecha: loan.ultimoPago, monto: aplicado,
    interes: Math.min(interes, aplicado), principal: principal,
    saldo: toNum(loan.saldoTotal)
  });
  if (loan.pagosRealizados.length > 120) loan.pagosRealizados.length = 120;
  return { aplicado, interes: Math.min(interes, aplicado), principal };
}


/* v133: convierte dinero a tiempo de trabajo usando el ingreso neto real configurado. */
function porcentajeRetencionTrabajo() {
  const explicit = toNum(state.job && state.job.impuestoPct);
  if (explicit >= 0 && explicit <= 60 && String(state.job.impuestoPct || "").trim() !== "") return explicit;
  return state.job && state.job.tipoLaboral === "1099" ? 28 : 18;
}

function tarifaNetaTrabajo() {
  const brutoHora = Math.max(toNum(state.job && state.job.pagoHora), 0);
  if (!brutoHora) return 0;
  return brutoHora * (1 - porcentajeRetencionTrabajo() / 100);
}

function gastoEnTiempoTrabajo(monto) {
  const tarifa = tarifaNetaTrabajo();
  const total = Math.abs(toNum(monto));
  if (!tarifa || !total) return null;
  const horas = total / tarifa;
  const minutosTotal = Math.max(1, Math.round(horas * 60));
  return { horas: minutosTotal / 60, horasEnteras: Math.floor(minutosTotal / 60), minutos: minutosTotal % 60, tarifaNeta: tarifa };
}

function textoGastoEnTiempo(monto) {
  const r = gastoEnTiempoTrabajo(monto);
  if (!r) return LANG === "es" ? "Configura tu tarifa en Trabajo para ver el costo en tiempo." : "Set your hourly rate in Work to see the time cost.";
  let tiempo = "";
  if (r.horasEnteras > 0) tiempo += r.horasEnteras + (LANG === "es" ? (r.horasEnteras === 1 ? " hora" : " horas") : (r.horasEnteras === 1 ? " hour" : " hours"));
  if (r.minutos > 0) tiempo += (tiempo ? " " : "") + r.minutos + " min";
  return LANG === "es"
    ? "Necesitas trabajar " + tiempo + " para pagar esto."
    : "You need to work " + tiempo + " to pay for this.";
}
