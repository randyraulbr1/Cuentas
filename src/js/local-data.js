"use strict";

/* ---------- Datos locales: cuentas y movimientos guardados solo en este telefono ----------
   La app ya no se conecta a ningun banco ni servidor. Las cuentas (debito, ahorro y
   tarjetas) y los movimientos (gastos e ingresos) se guardan por perfil en IndexedDB,
   junto con el resto de los datos (ver saveUserDataNow en storage.js).

   Se mantiene la misma forma de datos que usaba la conexion anterior para que todos
   los calculos sigan funcionando:
     cuenta     { account_id, name, mask, type: "depository"|"credit", subtype: "checking"|"savings",
                  balance_current, balance_available, balance_limit,
                  liab_apr, liab_pago_minimo, liab_fecha_limite }
     movimiento { id, fecha "YYYY-MM-DD", descripcion, merchant_name, monto (negativo = gasto),
                  categoria, account_id, account_name, account_mask, pendiente, ajustaSaldo } */

const LEGACY_CLOUD_CACHE_KEY = "cloud:cache";
const LEGACY_MIGRATED_KEY = "cloud:migrado-local";
const LEGACY_AUTH_KEYS = ["auth:session", "auth:device-credentials"];

const TX_CATEGORIES_GASTO = ["supermercado", "restaurantes", "gasolina", "transporte", "hipoteca_renta", "electricidad", "agua", "internet", "telefono", "seguros", "farmacia", "compras", "streaming", "suscripciones", "amazon", "walmart", "costco", "target", "tarjeta_credito", "transferencias", "otros"];
const TX_CATEGORIES_INGRESO = ["salario", "depositos", "transferencias", "otros"];

function hoyISO() { return dateKeyOf(new Date()); }
function numDe(v) { return toNum(String(v == null ? "" : v).replace(/,/g, "").replace(/[^0-9.-]/g, "")); }

/* Normaliza una fecha de CSV o de la conexion anterior a "YYYY-MM-DD". */
function normalizarFecha(raw) {
  const s = String(raw || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return y + "-" + String(m[1]).padStart(2, "0") + "-" + String(m[2]).padStart(2, "0");
  }
  const d = new Date(s);
  if (!isNaN(d)) return dateKeyOf(d);
  return hoyISO();
}

function cuentaTipo(acc) {
  if (!acc) return "debito";
  if (acc.type === "credit") return "credito";
  return String(acc.subtype || "").toLowerCase() === "savings" ? "ahorro" : "debito";
}
function cuentaTipoLabel(tipo) {
  if (tipo === "credito") return LANG === "es" ? "Tarjeta de crédito" : "Credit card";
  if (tipo === "ahorro") return LANG === "es" ? "Ahorro" : "Savings";
  return LANG === "es" ? "Débito" : "Checking";
}
function saldoCuenta(acc) {
  if (acc.type === "credit") return toNum(acc.balance_current);
  const disponible = acc.balance_available;
  return toNum(disponible != null && disponible !== "" ? disponible : acc.balance_current);
}
function saldoAhorroCuentas() {
  return state.localAccounts.filter((a) => cuentaTipo(a) === "ahorro").reduce((sum, a) => sum + Math.max(saldoCuenta(a), 0), 0);
}

/* Un movimiento creado a mano mueve el saldo de su cuenta.
   Debito/ahorro: el saldo sube con ingresos y baja con gastos.
   Credito: lo que debes sube con gastos y baja con pagos. */
function aplicarMovimientoASaldo(tx, signo) {
  if (!tx) return;
  const delta = toNum(tx.monto) * signo;
  const acc = tx.ajustaSaldo && tx.account_id ? state.localAccounts.find((a) => a.account_id === tx.account_id) : null;
  if (acc) {
    if (acc.type === "credit") {
      acc.balance_current = Math.round((toNum(acc.balance_current) - delta) * 100) / 100;
    } else {
      acc.balance_current = Math.round((saldoCuenta(acc) + delta) * 100) / 100;
      acc.balance_available = acc.balance_current;
    }
  }
  // Pago a una tarjeta: baja lo que se debe en esa tarjeta.
  const card = tx.ajustaTarjeta && tx.tarjeta_id ? state.localAccounts.find((a) => a.account_id === tx.tarjeta_id) : null;
  if (card) card.balance_current = Math.round(Math.max(toNum(card.balance_current) - Math.abs(toNum(tx.monto)) * signo, 0) * 100) / 100;
}

/* ---------- Color de cada cuenta y tarjeta (v191) ----------
   Se guarda en la cuenta como acc.color = "#rrggbb" (va en interno.cuentasLocales y en el
   respaldo). Sin color guardado, la cuenta se ve como antes. */
const COLORES_CUENTA = ["#1B4E8C", "#B3202E", "#6E7681", "#0E7C66", "#5B3A9E", "#111111", "#C2185B", "#E65100", "#B08D2E", "#00838F"];
function colorValido(c) { const s = String(c || "").trim(); return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : null; }
function colorCuenta(acc) { return acc ? colorValido(acc.color) : null; }
function mezclarConNegro(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.round(v * (1 - f)).toString(16).padStart(2, "0");
  return "#" + c((n >> 16) & 255) + c((n >> 8) & 255) + c(n & 255);
}
function colorEsClaro(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.45;
}
/* Fondo de tarjeta con el mismo estilo que los degradados de siempre. */
function degradadoCuenta(hex) {
  const claro = colorEsClaro(hex);
  return "linear-gradient(140deg," + hex + " 0%," + mezclarConNegro(hex, claro ? 0.1 : 0.4) + " 55%," + mezclarConNegro(hex, claro ? 0.22 : 0.62) + " 100%)";
}
function setCuentaFormColor(c) {
  if (!state.accountForm) return;
  state.accountForm.color = c === "auto" ? "" : (colorValido(c) || "");
  render();
}

/* ---------- Formulario de cuenta ---------- */
function nuevaCuenta(tipo) {
  pushOverlayNavState("cuentaForm");
  state.accountForm = { id: null, tipo: tipo === "credito" || tipo === "ahorro" ? tipo : "debito", nombre: "", saldo: "", mask: "", limite: "", apr: "", minimo: "", diaPago: "", color: "", error: "" };
  render();
}
function editarCuenta(id) {
  const acc = state.localAccounts.find((a) => a.account_id === id);
  if (!acc) return;
  pushOverlayNavState("cuentaForm");
  state.accountForm = {
    id: acc.account_id, tipo: cuentaTipo(acc), nombre: acc.name || "", saldo: String(saldoCuenta(acc) || ""), mask: acc.mask || "",
    limite: acc.balance_limit != null && acc.balance_limit !== "" ? String(acc.balance_limit) : "",
    apr: acc.liab_apr != null && acc.liab_apr !== "" ? String(acc.liab_apr) : "",
    minimo: acc.liab_pago_minimo != null && acc.liab_pago_minimo !== "" ? String(acc.liab_pago_minimo) : "",
    diaPago: acc.dia_pago ? String(acc.dia_pago) : "", color: colorCuenta(acc) || "", error: "",
  };
  state.confirmDeleteAccountId = null;
  render();
}
function cerrarCuentaForm() {
  state.accountForm = null; state.confirmDeleteAccountId = null;
  try { if (history.state && history.state.ccOverlay === "cuentaForm") { history.back(); return; } } catch (e) {}
  render();
}
function setCuentaFormTipo(tipo) { if (!state.accountForm) return; state.accountForm.tipo = tipo; render(); }
function guardarCuenta() {
  const f = state.accountForm;
  if (!f) return;
  const nombre = String(f.nombre || "").trim();
  if (!nombre) { f.error = LANG === "es" ? "Escribe un nombre para la cuenta." : "Enter a name for the account."; render(); return; }
  pushUndo();
  let acc = f.id ? state.localAccounts.find((a) => a.account_id === f.id) : null;
  if (!acc) { acc = { account_id: uid() }; state.localAccounts.push(acc); }
  acc.name = nombre;
  acc.mask = String(f.mask || "").replace(/\D/g, "").slice(-4);
  const color = colorValido(f.color);
  if (color) acc.color = color; else delete acc.color;
  const saldo = Math.round(numDe(f.saldo) * 100) / 100;
  if (f.tipo === "credito") {
    acc.type = "credit"; acc.subtype = "credit card";
    acc.balance_current = Math.max(saldo, 0); acc.balance_available = null;
    acc.balance_limit = f.limite !== "" ? Math.max(numDe(f.limite), 0) : null;
    acc.liab_apr = f.apr !== "" ? Math.max(numDe(f.apr), 0) : null;
    acc.liab_pago_minimo = f.minimo !== "" ? Math.max(numDe(f.minimo), 0) : null;
    const dia = parseInt(f.diaPago, 10);
    acc.dia_pago = dia >= 1 && dia <= 31 ? dia : null;
    acc.liab_fecha_limite = acc.dia_pago ? proximaFechaDia(acc.dia_pago) : null;
  } else {
    acc.type = "depository"; acc.subtype = f.tipo === "ahorro" ? "savings" : "checking";
    acc.balance_current = saldo; acc.balance_available = saldo;
    acc.balance_limit = null; acc.liab_apr = null; acc.liab_pago_minimo = null; acc.liab_fecha_limite = null; acc.dia_pago = null;
  }
  // Mantiene el nombre visible en los movimientos de esta cuenta
  state.localTxs.forEach((tx) => { if (tx.account_id === acc.account_id) { tx.account_name = acc.name; tx.account_mask = acc.mask; } });
  scheduleSave();
  cerrarCuentaForm();
}
function proximaFechaDia(dia) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const ultimoDia = (y, m) => new Date(y, m + 1, 0).getDate();
  let d = new Date(hoy.getFullYear(), hoy.getMonth(), Math.min(dia, ultimoDia(hoy.getFullYear(), hoy.getMonth())));
  if (d < hoy) d = new Date(hoy.getFullYear(), hoy.getMonth() + 1, Math.min(dia, ultimoDia(hoy.getFullYear(), hoy.getMonth() + 1)));
  return dateKeyOf(d);
}
/* Mantiene al dia la fecha de pago de las tarjetas con dia de pago fijo. */
function refrescarFechasTarjetas() {
  state.localAccounts.forEach((acc) => { if (acc.type === "credit" && acc.dia_pago) acc.liab_fecha_limite = proximaFechaDia(acc.dia_pago); });
}
function askDeleteAccount(id) { state.confirmDeleteAccountId = id; render(); }
function cancelDeleteAccount() { state.confirmDeleteAccountId = null; render(); }
function removeAccount(id) {
  pushUndo();
  state.localAccounts = state.localAccounts.filter((a) => a.account_id !== id);
  // Los movimientos se conservan; solo dejan de mover el saldo de una cuenta que ya no existe.
  state.localTxs.forEach((tx) => { if (tx.account_id === id) tx.ajustaSaldo = false; if (tx.tarjeta_id === id) tx.ajustaTarjeta = false; });
  delete state.accountOwner[id];
  scheduleSave();
  cerrarCuentaForm();
}

/* ---------- Formulario de movimiento ---------- */
function nuevoMovimiento(tipo) {
  pushOverlayNavState("txForm");
  const cuentaInicial = state.localAccounts.find((a) => cuentaTipo(a) === "debito") || state.localAccounts[0] || null;
  state.txForm = { id: null, tipo: tipo === "ingreso" ? "ingreso" : "gasto", monto: "", descripcion: "", categoria: "", cuenta: cuentaInicial ? cuentaInicial.account_id : "", fecha: hoyISO(), error: "" };
  render();
}
function pagarTarjeta(cardId) {
  const card = state.localAccounts.find((a) => a.account_id === cardId);
  if (!card) return;
  pushOverlayNavState("txForm");
  const desde = state.localAccounts.find((a) => cuentaTipo(a) === "debito") || null;
  const sugerido = toNum(card.liab_pago_minimo) > 0 ? Math.min(toNum(card.liab_pago_minimo), toNum(card.balance_current)) : 0;
  state.txForm = { id: null, tipo: "pago", monto: sugerido > 0 ? String(sugerido) : "", descripcion: "", categoria: "tarjeta_credito", cuenta: desde ? desde.account_id : "", tarjeta: card.account_id, fecha: hoyISO(), error: "" };
  render();
}
function editarMovimiento(id) {
  const tx = state.localTxs.find((x) => x.id === id);
  if (!tx) return;
  state.showTxDetalle = null;
  state.txForm = {
    id: tx.id, tipo: tx.tarjeta_id ? "pago" : toNum(tx.monto) > 0 ? "ingreso" : "gasto", monto: String(Math.abs(toNum(tx.monto))), tarjeta: tx.tarjeta_id || "",
    descripcion: tx.merchant_name || tx.descripcion || "", categoria: tx.categoria || "", cuenta: tx.account_id || "",
    fecha: normalizarFecha(tx.fecha), error: "",
  };
  render();
}
function cerrarTxForm() {
  state.txForm = null;
  try { if (history.state && (history.state.ccOverlay === "txForm" || history.state.ccOverlay === "txDetalle")) { history.back(); return; } } catch (e) {}
  render();
}
function setTxFormTipo(tipo) { if (!state.txForm) return; state.txForm.tipo = tipo; state.txForm.categoria = ""; render(); }
function guardarMovimiento() {
  const f = state.txForm;
  if (!f) return;
  const monto = Math.abs(Math.round(numDe(f.monto) * 100) / 100);
  if (!(monto > 0)) { f.error = LANG === "es" ? "Escribe una cantidad mayor que 0." : "Enter an amount greater than 0."; render(); return; }
  const esPago = f.tipo === "pago";
  const card = esPago ? state.localAccounts.find((a) => a.account_id === f.tarjeta && a.type === "credit") : null;
  if (esPago && !card) { f.error = LANG === "es" ? "Elige la tarjeta que pagaste." : "Choose the card you paid."; render(); return; }
  const descripcion = esPago
    ? (LANG === "es" ? "Pago a " : "Payment to ") + card.name
    : String(f.descripcion || "").trim() || (f.tipo === "ingreso" ? (LANG === "es" ? "Ingreso" : "Income") : (LANG === "es" ? "Gasto" : "Expense"));
  const signed = f.tipo === "ingreso" ? monto : -monto;
  let acc = state.localAccounts.find((a) => a.account_id === f.cuenta) || null;
  if (esPago && acc && acc.type === "credit") acc = null;
  const categoria = esPago ? "tarjeta_credito" : (f.categoria || guessCategory(descripcion, signed) || "otros");
  pushUndo();
  let tx = f.id ? state.localTxs.find((x) => x.id === f.id) : null;
  if (tx) aplicarMovimientoASaldo(tx, -1);
  else { tx = { id: uid(), pendiente: false }; state.localTxs.push(tx); }
  tx.fecha = normalizarFecha(f.fecha);
  tx.descripcion = descripcion;
  tx.merchant_name = descripcion;
  tx.monto = signed;
  tx.categoria = categoria;
  tx.account_id = acc ? acc.account_id : null;
  tx.account_name = acc ? acc.name : "";
  tx.account_mask = acc ? acc.mask : "";
  tx.ajustaSaldo = !!acc;
  tx.tarjeta_id = card ? card.account_id : null;
  tx.ajustaTarjeta = !!card;
  tx.manual = true;
  aplicarMovimientoASaldo(tx, 1);
  if (f.categoria && !esPago) learnCategory(descripcion, f.categoria);
  ordenarMovimientos();
  if (typeof syncFixedPaymentsFromBank === "function") syncFixedPaymentsFromBank();
  scheduleSave();
  cerrarTxForm();
}
function ordenarMovimientos() {
  state.localTxs.sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
}
function askDeleteTx(id) { state.confirmDeleteTxId = id; render(); }
function cancelDeleteTx() { state.confirmDeleteTxId = null; render(); }
function removeTx(id) {
  const tx = state.localTxs.find((x) => x.id === id);
  if (!tx) return;
  pushUndo();
  aplicarMovimientoASaldo(tx, -1);
  state.localTxs = state.localTxs.filter((x) => x.id !== id);
  delete state.notasTransacciones[id];
  state.confirmDeleteTxId = null;
  scheduleSave();
  cerrarDetalleTx();
}

/* ---------- Importar CSV del banco (opcional, todo en el telefono) ---------- */
function importarMovimientosCSV(nuevas) {
  const existentes = {};
  state.localTxs.forEach((tx) => { existentes[normalizarFecha(tx.fecha) + "|" + toNum(tx.monto).toFixed(2) + "|" + String(tx.descripcion || "").trim().toUpperCase()] = true; });
  let agregadas = 0;
  nuevas.forEach((raw) => {
    const fecha = normalizarFecha(raw.fecha);
    const key = fecha + "|" + toNum(raw.monto).toFixed(2) + "|" + String(raw.descripcion || "").trim().toUpperCase();
    if (existentes[key]) return;
    existentes[key] = true;
    state.localTxs.push({
      id: uid(), fecha: fecha, descripcion: raw.descripcion, merchant_name: raw.descripcion, monto: toNum(raw.monto),
      categoria: guessCategory(raw.descripcion, raw.monto) || "otros", account_id: null, account_name: "", account_mask: "",
      pendiente: false, ajustaSaldo: false, importado: true,
    });
    agregadas++;
  });
  ordenarMovimientos();
  return agregadas;
}

/* ---------- Migracion: datos que ya estaban en el telefono ----------
   1) La copia guardada de la conexion anterior (cuentas, saldos, tarjetas y movimientos)
      pasa al perfil abierto, una sola vez.
   2) Saldos de debito y tarjetas que se escribian a mano en versiones viejas pasan a cuentas.
   3) Movimientos importados por CSV en versiones viejas pasan a la lista de movimientos.
   Nada se borra: la copia anterior se queda guardada como respaldo. */
async function migrarDatosLocales() {
  if (!state.activeProfileId) return false;
  let changed = false;
  let yaMigrado = null;
  try { yaMigrado = await idbGet(LEGACY_MIGRATED_KEY); } catch (e) {}
  if (!yaMigrado) {
    let cache = null;
    try { cache = await idbGet(LEGACY_CLOUD_CACHE_KEY); } catch (e) {}
    if (cache && (Array.isArray(cache.cloudAccounts) || Array.isArray(cache.cloudTransactions))) {
      const cuentasPrevias = (cache.cloudAccounts || []).filter((a) => a && a.account_id);
      const ids = {};
      state.localAccounts.forEach((a) => { ids[a.account_id] = true; });
      cuentasPrevias.forEach((a) => {
        if (ids[a.account_id]) return;
        const copia = {
          account_id: a.account_id, name: a.name || a.official_name || (LANG === "es" ? "Cuenta" : "Account"), mask: a.mask || "",
          type: a.type === "credit" ? "credit" : "depository", subtype: a.subtype || (a.type === "credit" ? "credit card" : "checking"),
          balance_current: a.balance_current != null ? toNum(a.balance_current) : 0,
          balance_available: a.balance_available != null ? toNum(a.balance_available) : null,
          balance_limit: a.balance_limit != null ? toNum(a.balance_limit) : null,
          liab_apr: a.liab_apr != null ? toNum(a.liab_apr) : null,
          liab_pago_minimo: a.liab_pago_minimo != null ? toNum(a.liab_pago_minimo) : null,
          liab_fecha_limite: a.liab_fecha_limite ? String(a.liab_fecha_limite).slice(0, 10) : null,
          dia_pago: a.liab_fecha_limite ? (parseInt(String(a.liab_fecha_limite).slice(8, 10), 10) || null) : null,
        };
        state.localAccounts.push(copia);
        ids[a.account_id] = true;
      });
      const txIds = {};
      state.localTxs.forEach((tx) => { txIds[tx.id] = true; });
      (cache.cloudTransactions || []).forEach((tx) => {
        if (!tx || txIds[tx.id]) return;
        state.localTxs.push({
          id: tx.id || uid(), fecha: normalizarFecha(tx.fecha), descripcion: tx.descripcion || tx.merchant_name || "",
          merchant_name: tx.merchant_name || "", monto: toNum(tx.monto), categoria: tx.categoria || "otros",
          account_id: tx.account_id || null, account_name: tx.account_name || "", account_mask: tx.account_mask || "",
          pendiente: false, ajustaSaldo: false, importado: true,
        });
      });
      // El dueño de cada banco (modo pareja) pasa a cada cuenta, si no estaba marcado a mano.
      (cache.cloudInstitutions || []).forEach((inst) => {
        if (!inst || !inst.owner) return;
        const key = inst.plaid_item_id || inst.item_id || inst.id;
        cuentasPrevias.forEach((a) => {
          if ((a.item_id || a.plaid_item_id) === key && !state.accountOwner[a.account_id]) state.accountOwner[a.account_id] = inst.owner;
        });
      });
      changed = true;
    }
    try { await idbSet(LEGACY_MIGRATED_KEY, { perfil: state.activeProfileId, fecha: new Date().toISOString() }); } catch (e) {}
  }
  // La sesion con el servidor anterior ya no se usa.
  for (const key of LEGACY_AUTH_KEYS) { try { await idbSet(key, null); } catch (e) {} }

  // Tarjetas escritas a mano en versiones viejas
  if (state.cards && state.cards.length) {
    state.cards.forEach((c) => {
      if (!String(c.nombre || "").trim() && !toNum(c.saldo) && !toNum(c.limite)) return;
      state.localAccounts.push({
        account_id: c.id || uid(), name: String(c.nombre || "").trim() || (LANG === "es" ? "Tarjeta" : "Card"), mask: "",
        type: "credit", subtype: "credit card", balance_current: Math.max(toNum(c.saldo), 0), balance_available: null,
        balance_limit: toNum(c.limite) > 0 ? toNum(c.limite) : null, liab_apr: toNum(c.apr) > 0 ? toNum(c.apr) : null,
        liab_pago_minimo: toNum(c.minimo) > 0 ? toNum(c.minimo) : null, liab_fecha_limite: null, dia_pago: null,
      });
    });
    state.cards = [];
    changed = true;
  }
  // Saldo de debito escrito a mano en versiones viejas
  if (toNum(state.debito) !== 0 && !state.localAccounts.some((a) => cuentaTipo(a) === "debito")) {
    state.localAccounts.push({ account_id: uid(), name: LANG === "es" ? "Débito" : "Checking", mask: "", type: "depository", subtype: "checking", balance_current: toNum(state.debito), balance_available: toNum(state.debito), balance_limit: null });
    state.debito = "";
    changed = true;
  }
  // Movimientos importados por CSV en versiones viejas
  if (state.bankTransactions && state.bankTransactions.length) {
    importarMovimientosCSV(state.bankTransactions);
    state.bankTransactions = [];
    changed = true;
  }
  if (changed) {
    ordenarMovimientos();
    if (typeof syncFixedPaymentsFromBank === "function") syncFixedPaymentsFromBank();
    await saveUserDataNow();
  }
  return changed;
}

/* ---------- Respaldo: copiar y pegar como texto (funciona igual en la app y en el navegador) ---------- */
function textoRespaldo() {
  const profile = state.profiles.find((p) => p.id === state.activeProfileId);
  return JSON.stringify({ app: "305 Save", tipo: "respaldo", formato: 1, version: APP_VERSION, fecha: new Date().toISOString(), perfil: profile ? profile.nombre : "", datos: buildUserPayload() });
}
const ULTIMO_RESPALDO_KEY = "cuentas-claras:ultimo-respaldo";
/* Recordatorio en Inicio: hay datos y no se copia un respaldo hace 30 dias o nunca. */
function necesitaRespaldo() {
  if (!state.localAccounts.length && !state.localTxs.length) return false;
  let ultimo = null;
  try { ultimo = localStorage.getItem(ULTIMO_RESPALDO_KEY); } catch (e) {}
  if (!ultimo) return true;
  return (Date.now() - new Date(ultimo).getTime()) > 30 * 24 * 3600 * 1000;
}
async function copiarRespaldo() {
  const texto = textoRespaldo();
  let ok = false;
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(texto); ok = true; } } catch (e) {}
  if (!ok) {
    try {
      const ta = document.createElement("textarea");
      ta.value = texto; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); document.body.removeChild(ta);
    } catch (e) {}
  }
  if (ok) { try { localStorage.setItem(ULTIMO_RESPALDO_KEY, new Date().toISOString()); } catch (e) {} }
  state.respaldoMsg = ok
    ? (LANG === "es" ? "Respaldo copiado. Pégalo en una nota o mándatelo por correo para guardarlo." : "Backup copied. Paste it into a note or email it to yourself.")
    : (LANG === "es" ? "No se pudo copiar. Intenta otra vez." : "Could not copy. Try again.");
  render();
}
function abrirRestaurarRespaldo() { state.restaurarRespaldo = { texto: "", error: "", confirmar: false }; render(); }
function cerrarRestaurarRespaldo() { state.restaurarRespaldo = null; render(); }
function leerRespaldo(texto) {
  let data = null;
  try { data = JSON.parse(String(texto || "").trim()); } catch (e) { return null; }
  if (data && data.app === "305 Save" && !data.datos && data.interno && typeof internoCrudo === "function") data.datos = internoCrudo(data);
  if (!data || data.app !== "305 Save" || !data.datos || typeof data.datos !== "object") return null;
  return data;
}
function pedirConfirmarRestaurar() {
  const r = state.restaurarRespaldo;
  if (!r) return;
  const data = leerRespaldo(r.texto);
  if (!data) { r.error = LANG === "es" ? "Ese texto no es un respaldo de 305 Save." : "That text is not a 305 Save backup."; render(); return; }
  r.error = ""; r.confirmar = true; r.fecha = data.fecha || ""; render();
}
async function confirmarRestaurar() {
  const r = state.restaurarRespaldo;
  if (!r || !state.activeProfileId) return;
  const data = leerRespaldo(r.texto);
  if (!data) return;
  // Cancela un guardado pendiente para que no pise el respaldo recien escrito.
  if (saveTimeout) { clearTimeout(saveTimeout); saveTimeout = null; }
  try { await idbSet(dataKeyV3(state.activeProfileId), data.datos); } catch (e) {
    try { localStorage.setItem(dataKeyV3(state.activeProfileId), JSON.stringify(data.datos)); } catch (e2) {}
  }
  state.restaurarRespaldo = null;
  state.respaldoMsg = LANG === "es" ? "Respaldo restaurado." : "Backup restored.";
  await enterProfile(state.activeProfileId);
  state.activeTab = "opciones";
  render();
}
function ahorroTotalLocal() { return saldoAhorroCuentas() + toNum(state.ahorroActual); }
/* Un pago a la tarjeta no es gasto nuevo: el gasto ya se conto cuando se uso la tarjeta. */
function esGastoReal(tx) { return toNum(tx.monto) < 0 && tx.categoria !== "tarjeta_credito" && !tx.tarjeta_id; }
/* Ajusta la cuenta de debito principal (la primera). Sin cuentas, usa el saldo viejo escrito a mano. */
function ajustarDebitoPrincipal(delta) {
  const acc = state.localAccounts.find((a) => cuentaTipo(a) === "debito");
  if (acc) {
    acc.balance_current = Math.round((saldoCuenta(acc) + toNum(delta)) * 100) / 100;
    acc.balance_available = acc.balance_current;
  } else {
    state.debito = String(Math.round((toNum(state.debito) + toNum(delta)) * 100) / 100);
  }
}
