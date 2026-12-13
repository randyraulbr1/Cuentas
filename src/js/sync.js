"use strict";

/* ---------- Sincronizacion con un repositorio privado de GitHub ----------
 * El telefono sigue siendo la fuente principal y funciona sin internet.
 * Cuando hay conexion, la app descarga datos.json del repositorio privado
 * (por defecto "305-datos"), lo mezcla con lo local sin borrar lo que se
 * marco en el telefono y sube el resultado. Ver DATOS.md.
 *
 * El token de GitHub nunca va en el codigo ni en el archivo:
 * - En la app Android se guarda cifrado con el Keystore y la app solo lo
 *   entrega despues de desbloquear con el PIN o la huella.
 * - En el navegador se guarda cifrado con una llave que no se puede exportar,
 *   y solo se usa con la app desbloqueada (hace falta tener PIN).
 */

const SYNC_KEY_PREFIX = "305save:sync:";
const SYNC_BASE_PREFIX = "305save:sync-base:";
const SYNC_WEBKEY = "305save:sync-webkey";
const SYNC_REPO_DEFECTO = "305-datos";
const SYNC_ARCHIVO_DEFECTO = "datos.json";
const SYNC_DEBOUNCE_MS = 8000;
let syncTimer = null;
let syncEnCurso = false;
let syncIgnorarCambiosHasta = 0;
let tokenEnMemoria = null;

function syncKey() { return SYNC_KEY_PREFIX + (state.activeProfileId || ""); }
function syncBaseKey() { return SYNC_BASE_PREFIX + (state.activeProfileId || ""); }

function syncConfig() {
  try { return JSON.parse(localStorage.getItem(syncKey()) || "null"); } catch (e) { return null; }
}
function guardarSyncConfig(cfg) {
  try {
    if (cfg) localStorage.setItem(syncKey(), JSON.stringify(cfg));
    else localStorage.removeItem(syncKey());
  } catch (e) {}
}
function syncActiva() {
  const c = syncConfig();
  return !!(c && c.owner && c.repo && (c.conToken || c.token));
}

/* ---------- Token ---------- */
function bridgeToken() {
  const b = window.AndroidBridge;
  return b && typeof b.getSyncToken === "function" && typeof b.setSyncToken === "function" ? b : null;
}
function puedeGuardarToken() {
  if (isAndroidShell()) return !!bridgeToken();
  let pin = false;
  try { pin = !!localStorage.getItem(PIN_HASH_KEY); } catch (e) {}
  return pin && !!(window.crypto && crypto.subtle);
}
function b64DeBytes(bytes) { let s = ""; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
function bytesDeB64(b64) { const s = atob(b64); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

async function llaveWeb() {
  let k = null;
  try { k = await idbGet(SYNC_WEBKEY); } catch (e) {}
  if (k) return k;
  k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await idbSet(SYNC_WEBKEY, k);
  return k;
}

async function guardarToken(token) {
  tokenEnMemoria = null;
  if (isAndroidShell()) {
    const b = bridgeToken();
    if (!b) return false;
    let ok = false;
    try { ok = !!b.setSyncToken(token); } catch (e) { ok = false; }
    if (ok) tokenEnMemoria = token;
    return ok;
  }
  if (!puedeGuardarToken()) return false;
  const c = syncConfig() || {};
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await llaveWeb(), new TextEncoder().encode(token));
  c.tokenWeb = { iv: b64DeBytes(iv), datos: b64DeBytes(new Uint8Array(cifrado)) };
  guardarSyncConfig(c);
  tokenEnMemoria = token;
  return true;
}

async function leerToken() {
  if (state.appLocked) return "";
  if (tokenEnMemoria) return tokenEnMemoria;
  if (isAndroidShell()) {
    const b = bridgeToken();
    if (!b) return "";
    try { tokenEnMemoria = String(b.getSyncToken() || ""); } catch (e) { tokenEnMemoria = ""; }
    return tokenEnMemoria;
  }
  const c = syncConfig();
  if (!c || !c.tokenWeb) return "";
  try {
    const claro = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytesDeB64(c.tokenWeb.iv) }, await llaveWeb(), bytesDeB64(c.tokenWeb.datos));
    tokenEnMemoria = new TextDecoder().decode(claro);
  } catch (e) { tokenEnMemoria = ""; }
  return tokenEnMemoria;
}

function borrarToken() {
  tokenEnMemoria = null;
  const b = window.AndroidBridge;
  if (b && typeof b.clearSyncToken === "function") { try { b.clearSyncToken(); } catch (e) {} }
}

/* v188 guardaba el token sin cifrar: se pasa al almacen protegido o se borra. */
async function migrarTokenPlano() {
  const c = syncConfig();
  if (!c || !c.token) return;
  const plano = c.token;
  delete c.token;
  guardarSyncConfig(c);
  const ok = puedeGuardarToken() && await guardarToken(plano);
  const c2 = syncConfig() || c;
  c2.conToken = !!ok;
  c2.repoVerificado = false;
  guardarSyncConfig(c2);
}

/* ---------- Archivo datos.json ---------- */
function utf8ABase64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function base64AUtf8(b64) {
  return new TextDecoder().decode(bytesDeB64(String(b64 || "").replace(/\s/g, "")));
}

function fechaDiaDelMes(dia) {
  const d = parseInt(dia, 10);
  if (!d) return null;
  const now = new Date();
  const ultimo = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return monthKey() + "-" + String(Math.min(Math.max(d, 1), ultimo)).padStart(2, "0");
}
function fechaISO(d) {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x)) return null;
  return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
}
function redondear(n) { return Math.round(toNum(n) * 100) / 100; }
function vacio(v) { return v === null || v === undefined || String(v).trim() === ""; }

function esAhorro(a) { return !!a && a.type !== "credit" && String(a.subtype || "").toLowerCase() === "savings"; }
function saldoDe(a) { return vacio(a.balance_available) ? toNum(a.balance_current) : toNum(a.balance_available); }

/* Secciones legibles que pidio el usuario, generadas desde los datos internos. */
function seccionesLegibles(d) {
  const mes = monthKey();
  const subs = Array.isArray(d.subs) ? d.subs : [];
  const cuentas = Array.isArray(d.cuentasLocales) ? d.cuentasLocales : [];
  const loans = Array.isArray(d.loans) ? d.loans : [];
  const turnos = Array.isArray(d.turnos) ? d.turnos : [];
  const suscripciones = subs.map((s) => ({
    id: s.id, nombre: s.nombre || "", monto: redondear(s.monto),
    diaCobro: parseInt(s.diaPago, 10) || null, fechaCobro: fechaDiaDelMes(s.diaPago),
    pagado: s.pagadoMes === mes,
  }));
  const deudas = cuentas.filter((a) => a && a.type === "credit").map((a) => ({
    id: a.account_id, tipo: "tarjeta", nombre: a.name || "", balance: redondear(a.balance_current),
    pagoMinimo: vacio(a.liab_pago_minimo) ? null : redondear(a.liab_pago_minimo),
    fechaVencimiento: a.liab_fecha_limite || null,
  })).concat(loans.map((l) => {
    let np = null;
    try { np = l.ultimoPago && typeof nextGenericPayInfo === "function" ? nextGenericPayInfo(l.ultimoPago, l.frecuencia) : null; } catch (e) { np = null; }
    return {
      id: l.id, tipo: "prestamo", nombre: l.nombre || "", balance: redondear(l.saldoTotal),
      pagoMinimo: vacio(l.montoPago) ? null : redondear(l.montoPago),
      fechaVencimiento: np && np.date ? fechaISO(np.date) : null,
    };
  }));
  const cuentasAhorro = cuentas.filter(esAhorro).map((a) => ({ id: a.account_id, nombre: a.name || "", saldo: redondear(saldoDe(a)) }));
  const ahorros = {
    total: redondear(cuentasAhorro.reduce((s, a) => s + a.saldo, 0) + toNum(d.ahorroActual)),
    cuentas: cuentasAhorro,
    ahorroAparte: redondear(d.ahorroActual),
    meta: vacio(d.metaAhorro) ? null : redondear(d.metaAhorro),
  };
  const lista = suscripciones.map((s) => ({ nombre: s.nombre, monto: s.monto, fecha: s.fechaCobro, pagado: s.pagado }));
  const pagosDelMes = {
    mes, lista,
    totalPagado: redondear(lista.filter((x) => x.pagado).reduce((s, x) => s + x.monto, 0)),
    totalPendiente: redondear(lista.filter((x) => !x.pagado).reduce((s, x) => s + x.monto, 0)),
  };
  const turnosLegibles = turnos.map((tu) => {
    let horas = null;
    try { horas = typeof turnoHoras === "function" ? redondear(turnoHoras(tu, false)) : null; } catch (e) { horas = null; }
    return {
      id: tu.id, fecha: tu.fecha || fechaISO(tu.horaInicio), inicio: tu.horaInicio || null, fin: tu.horaFin || null,
      horas, propinas: redondear(tu.propinas), notas: tu.notas || "",
    };
  });
  const ta = d.turnoActivo;
  return {
    suscripciones, deudas, ahorros, pagosDelMes, turnos: turnosLegibles,
    turnoActivo: ta ? { inicio: ta.horaInicio || null, enBreak: !!ta.breakActivo } : null,
  };
}

function archivoDesde(datos) {
  const interno = Object.assign({}, datos);
  const notas = Array.isArray(interno.notas) ? interno.notas : [];
  delete interno.notas;
  return Object.assign({
    app: "305 Save", tipo: "datos", formato: 2, version: APP_VERSION,
    actualizado: new Date().toISOString(), actualizadoPor: "app",
  }, seccionesLegibles(datos), { notas, interno });
}

/* Las notas que escribe el asistente pueden venir sin id: se les da uno estable. */
function idNota(n) {
  const txt = [n.fecha, n.tipo, n.titulo, n.texto].map((x) => String(x == null ? "" : x)).join("|");
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return "nota_" + h.toString(36);
}
function normalizarNotas(arr) {
  return (Array.isArray(arr) ? arr : []).filter((n) => n && typeof n === "object" && (n.titulo || n.texto))
    .map((n) => (n.id == null || n.id === "" ? Object.assign({ id: idNota(n) }, n) : Object.assign({}, n, { id: String(n.id) })));
}

/* Datos internos del archivo tal como estan, sin aplicar cambios de las secciones legibles. */
function internoCrudo(archivo) {
  if (!archivo || typeof archivo !== "object") return null;
  const fuente = archivo.interno || archivo.datos;
  if (!fuente || typeof fuente !== "object") return null;
  const d = JSON.parse(JSON.stringify(fuente));
  d.notas = normalizarNotas(Array.isArray(archivo.notas) ? archivo.notas : d.notas);
  return d;
}

/* Datos internos de un archivo remoto, con los cambios que el asistente hizo
 * en las secciones legibles. Un cambio se nota comparando con el ultimo archivo
 * sincronizado (base) o, si no hay base, con lo que dicen sus propios datos internos. */
function internoDesdeArchivo(archivo, baseArchivo) {
  const d = internoCrudo(archivo);
  if (!d) return null;
  const base = baseArchivo || seccionesLegibles(d);
  const mapa = (arr, k) => { const m = new Map(); (Array.isArray(arr) ? arr : []).forEach((x) => { if (x && x[k || "id"] != null) m.set(String(x[k || "id"]), x); }); return m; };
  const cambio = (r, b, campo) => r[campo] !== undefined && (!b || JSON.stringify(r[campo]) !== JSON.stringify(b[campo]));
  const texto = (v) => (v === null || v === undefined ? "" : String(v));
  const mes = monthKey();

  if (!Array.isArray(d.subs)) d.subs = [];
  const subsBase = mapa(base.suscripciones), subsInt = mapa(d.subs);
  (Array.isArray(archivo.suscripciones) ? archivo.suscripciones : []).forEach((r) => {
    if (!r || typeof r !== "object") return;
    const b = r.id != null ? subsBase.get(String(r.id)) : null;
    let s = r.id != null ? subsInt.get(String(r.id)) : null;
    if (!s) {
      if (b || !r.nombre) return; // ya se habia borrado, o no trae nombre
      s = { id: r.id != null ? String(r.id) : uid(), nombre: "", monto: "", categoria: "otro", icono: "receipt", diaPago: "", pagadoMes: "" };
      d.subs.push(s);
    }
    if (cambio(r, b, "nombre")) s.nombre = texto(r.nombre);
    if (cambio(r, b, "monto")) s.monto = texto(r.monto);
    if (cambio(r, b, "diaCobro")) s.diaPago = texto(r.diaCobro);
    if (cambio(r, b, "pagado")) s.pagadoMes = r.pagado ? mes : "";
  });

  if (!Array.isArray(d.cuentasLocales)) d.cuentasLocales = [];
  if (!Array.isArray(d.loans)) d.loans = [];
  const deudasBase = mapa(base.deudas), ctas = mapa(d.cuentasLocales, "account_id"), loans = mapa(d.loans);
  (Array.isArray(archivo.deudas) ? archivo.deudas : []).forEach((r) => {
    if (!r || typeof r !== "object") return;
    const b = r.id != null ? deudasBase.get(String(r.id)) : null;
    if (r.tipo === "prestamo") {
      let l = r.id != null ? loans.get(String(r.id)) : null;
      if (!l) {
        if (b || !r.nombre) return;
        l = { id: r.id != null ? String(r.id) : uid(), nombre: "", saldoTotal: "", montoOriginal: "", montoPago: "", tasa: "", frecuencia: "mensual", ultimoPago: "", automatico: false, fuenteAutomatica: "debito", pagosRealizados: [] };
        d.loans.push(l);
      }
      if (cambio(r, b, "nombre")) l.nombre = texto(r.nombre);
      if (cambio(r, b, "balance")) { l.saldoTotal = texto(r.balance); if (vacio(l.montoOriginal)) l.montoOriginal = texto(r.balance); }
      if (cambio(r, b, "pagoMinimo")) l.montoPago = texto(r.pagoMinimo);
    } else {
      let a = r.id != null ? ctas.get(String(r.id)) : null;
      if (!a) {
        if (b || !r.nombre) return;
        a = { account_id: r.id != null ? String(r.id) : uid(), name: "", mask: "", type: "credit", subtype: "credit card", balance_current: 0, balance_available: null, balance_limit: null, liab_apr: null, liab_pago_minimo: null, liab_fecha_limite: null };
        d.cuentasLocales.push(a);
      }
      if (cambio(r, b, "nombre")) a.name = texto(r.nombre);
      if (cambio(r, b, "balance")) a.balance_current = toNum(r.balance);
      if (cambio(r, b, "pagoMinimo")) a.liab_pago_minimo = vacio(r.pagoMinimo) ? null : toNum(r.pagoMinimo);
      if (cambio(r, b, "fechaVencimiento")) {
        a.liab_fecha_limite = r.fechaVencimiento ? String(r.fechaVencimiento).slice(0, 10) : null;
        a.dia_pago = a.liab_fecha_limite ? (parseInt(a.liab_fecha_limite.slice(8, 10), 10) || null) : null;
      }
    }
  });

  const ah = archivo.ahorros && typeof archivo.ahorros === "object" ? archivo.ahorros : null;
  if (ah) {
    const bAh = base.ahorros || null;
    const ahBase = mapa(bAh && bAh.cuentas);
    (Array.isArray(ah.cuentas) ? ah.cuentas : []).forEach((r) => {
      if (!r || r.id == null) return;
      const a = ctas.get(String(r.id));
      if (!a) return;
      const b = ahBase.get(String(r.id));
      if (cambio(r, b, "nombre")) a.name = texto(r.nombre);
      if (cambio(r, b, "saldo")) { a.balance_current = toNum(r.saldo); if (!vacio(a.balance_available)) a.balance_available = toNum(r.saldo); }
    });
    if (cambio(ah, bAh, "ahorroAparte")) d.ahorroActual = texto(ah.ahorroAparte);
    if (cambio(ah, bAh, "meta")) d.metaAhorro = texto(ah.meta);
  }
  return d;
}

/* ---------- Mezcla de tres vias: base (ultima sync), telefono y repositorio ---------- */
function estable(x) {
  if (Array.isArray(x)) return "[" + x.map(estable).join(",") + "]";
  if (x && typeof x === "object") return "{" + Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + estable(x[k])).join(",") + "}";
  return JSON.stringify(x === undefined ? null : x);
}
function igual(a, b) { return estable(a) === estable(b); }
function esObjetoPlano(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
function idDe(x) { return esObjetoPlano(x) ? (x.id != null ? "id:" + x.id : x.account_id != null ? "acc:" + x.account_id : null) : null; }
function esListaConId(arr) { return Array.isArray(arr) && arr.every((x) => idDe(x) !== null); }

function mezclar(b, l, r) {
  if (igual(l, r)) return l;
  if (b !== undefined && igual(l, b)) return r;   // solo cambio el repositorio
  if (b !== undefined && igual(r, b)) return l;   // solo cambio el telefono
  if (l === undefined) return b === undefined ? r : undefined; // el telefono lo quito
  if (r === undefined) return b === undefined ? l : l;
  if (Array.isArray(l) && Array.isArray(r) && esListaConId(l) && esListaConId(r) && (b === undefined || esListaConId(b))) return mezclarLista(b || [], l, r);
  if (esObjetoPlano(l) && esObjetoPlano(r)) {
    const bo = esObjetoPlano(b) ? b : {};
    const out = {};
    new Set(Object.keys(l).concat(Object.keys(r))).forEach((k) => {
      const v = mezclar(bo[k], l[k], r[k]);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  return l;                                       // cambiaron los dos: gana el telefono
}

function mezclarLista(b, l, r) {
  const mb = new Map(b.map((x) => [idDe(x), x]));
  const mr = new Map(r.map((x) => [idDe(x), x]));
  const ml = new Set(l.map(idDe));
  const out = [];
  l.forEach((li) => {
    const id = idDe(li);
    const bi = mb.get(id), ri = mr.get(id);
    if (ri !== undefined) out.push(mezclar(bi, li, ri));
    else if (bi !== undefined && igual(li, bi)) return; // lo quito el repositorio y el telefono no lo toco
    else out.push(li);
  });
  r.forEach((ri) => {
    const id = idDe(ri);
    if (ml.has(id)) return;
    const bi = mb.get(id);
    if (bi !== undefined && igual(ri, bi)) return;      // lo quito el telefono
    out.push(ri);
  });
  return out;
}

/* ---------- GitHub ---------- */
function rutaArchivo(c) { return String(c.path || SYNC_ARCHIVO_DEFECTO).split("/").map(encodeURIComponent).join("/"); }
function urlRepo(c) { return "https://api.github.com/repos/" + encodeURIComponent(c.owner) + "/" + encodeURIComponent(c.repo); }

async function githubPedir(token, url, metodo, cuerpo) {
  const res = await fetch(url, {
    method: metodo || "GET",
    cache: "no-store",
    headers: Object.assign({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
    }, cuerpo ? { "Content-Type": "application/json" } : {}),
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) {}
  return { status: res.status, json };
}

function syncErrorTexto(status) {
  const es = LANG === "es";
  if (status === 401) return es ? "El token no sirve o se venció. Crea uno nuevo." : "The token is invalid or expired. Create a new one.";
  if (status === 403) return es ? "El token no tiene permiso para escribir en ese repositorio." : "The token can't write to that repository.";
  if (status === 404) return es ? "No encuentro el repositorio. Revisa el usuario, el nombre y que el token tenga acceso a él." : "Repository not found. Check the owner, the name and that the token can access it.";
  if (status === "publico") return es ? "Ese repositorio es público. Tus datos de dinero solo se guardan en un repositorio privado." : "That repository is public. Your money data only goes to a private repository.";
  if (status === "sinToken") return es ? "Vuelve a escribir el token en Cambiar repositorio o token." : "Enter the token again under Change repository or token.";
  if (status === "apk") return es ? "Instala el APK nuevo de 305 Save para guardar el token protegido por el PIN." : "Install the new 305 Save APK to store the token behind the PIN.";
  if (status === "pin") return es ? "Activa primero el PIN en Opciones → Seguridad local para proteger el token." : "Turn on the PIN first (Options → Local security) to protect the token.";
  return (es ? "No se pudo sincronizar (error " : "Couldn't sync (error ") + status + "). " + (es ? "Lo intento otra vez más tarde." : "I'll try again later.");
}

async function leerBase() { try { return (await idbGet(syncBaseKey())) || null; } catch (e) { return null; } }
async function guardarBase(archivo) { try { await idbSet(syncBaseKey(), archivo || undefined); } catch (e) {} }

function huellaDatos() {
  const txt = JSON.stringify(buildUserPayload());
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return txt.length + ":" + h.toString(36);
}
function hayCambiosLocales(c) { return huellaDatos() !== c.huella; }

/* Escribe los datos mezclados en el telefono, como un respaldo restaurado. */
async function aplicarDatosRemotos(datos) {
  if (saveTimeout) { clearTimeout(saveTimeout); saveTimeout = null; }
  syncIgnorarCambiosHasta = Date.now() + 3000;
  const antesSinLeer = notasSinLeerIds();
  try { await idbSet(dataKeyV3(state.activeProfileId), datos); } catch (e) {
    try { localStorage.setItem(dataKeyV3(state.activeProfileId), JSON.stringify(datos)); } catch (e2) {}
  }
  const tab = state.activeTab;
  await enterProfile(state.activeProfileId);
  state.activeTab = tab;
  syncIgnorarCambiosHasta = Date.now() + 1500;
  const nuevas = notasSinLeerIds().filter((id) => antesSinLeer.indexOf(id) === -1);
  if (nuevas.length && typeof notifyBreak === "function") {
    notifyBreak(LANG === "es" ? "Notas nuevas" : "New notes",
      LANG === "es" ? "Tienes " + nuevas.length + (nuevas.length === 1 ? " nota nueva en Inicio." : " notas nuevas en Inicio.") : "You have " + nuevas.length + " new note(s) on Home.");
  }
}

async function subir(c, token, sha) {
  const archivo = archivoDesde(buildUserPayload());
  const r = await githubPedir(token, urlRepo(c) + "/contents/" + rutaArchivo(c), "PUT", {
    message: "305 Save: datos actualizados desde el teléfono",
    content: utf8ABase64(JSON.stringify(archivo, null, 2)),
    sha: sha || undefined,
  });
  if (r.status === 200 || r.status === 201) {
    c.lastSha = r.json && r.json.content ? r.json.content.sha : null;
    c.huella = huellaDatos();
    await guardarBase(archivo);
    return;
  }
  throw Object.assign(new Error("put"), { status: r.status });
}

async function comprobarRepoPrivado(c, token) {
  const r = await githubPedir(token, urlRepo(c));
  if (r.status !== 200) throw Object.assign(new Error("repo"), { status: r.status });
  if (!r.json || r.json.private !== true) throw Object.assign(new Error("publico"), { status: "publico" });
}

function seccionesDelArchivo(a) {
  return { suscripciones: a.suscripciones, deudas: a.deudas, ahorros: a.ahorros, pagosDelMes: a.pagosDelMes, turnos: a.turnos, turnoActivo: a.turnoActivo };
}

/* Descarga, mezcla y sube. Sin internet no muestra error: lo intenta despues. */
async function sincronizar(opts) {
  opts = opts || {};
  if (!state.activeProfileId || syncEnCurso || state.appLocked) return;
  await migrarTokenPlano();
  const c = syncConfig();
  if (!c || !c.owner || !c.repo) return;
  if (navigator.onLine === false) { state.syncEstado = { pendiente: true }; render(); return; }
  const token = c.conToken ? await leerToken() : "";
  if (!token) {
    state.syncEstado = { error: syncErrorTexto(isAndroidShell() && !bridgeToken() ? "apk" : "sinToken") };
    render(); return;
  }
  syncEnCurso = true;
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  state.syncEstado = { ocupado: true };
  try {
    if (!c.repoVerificado) { await comprobarRepoPrivado(c, token); c.repoVerificado = true; guardarSyncConfig(c); }
    const r = await githubPedir(token, urlRepo(c) + "/contents/" + rutaArchivo(c) + "?t=" + Date.now());
    if (r.status === 404) {
      await subir(c, token, null);
    } else if (r.status !== 200 || !r.json) {
      throw Object.assign(new Error("get"), { status: r.status });
    } else {
      const shaRemoto = r.json.sha;
      let remoto = null;
      try { remoto = JSON.parse(base64AUtf8(r.json.content)); } catch (e) { remoto = null; }
      const base = await leerBase();
      const remotoInterno = internoDesdeArchivo(remoto, base);
      if (!remotoInterno || opts.subirLocal) {
        await subir(c, token, shaRemoto);
      } else if (!c.lastSha && !opts.decidido) {
        state.syncPregunta = { fecha: remoto.actualizado || "" };
        state.syncEstado = null;
        return;
      } else if (opts.usarRemoto) {
        await aplicarDatosRemotos(remotoInterno);
        await subir(c, token, shaRemoto);
      } else if (shaRemoto === c.lastSha) {
        if (hayCambiosLocales(c)) await subir(c, token, shaRemoto);
      } else {
        const local = JSON.parse(JSON.stringify(buildUserPayload()));
        const baseInterno = base ? internoCrudo(base) : undefined;
        const mezclado = mezclar(baseInterno || undefined, local, remotoInterno);
        if (!igual(mezclado, local)) await aplicarDatosRemotos(mezclado);
        const crudo = internoCrudo(remoto);
        if (igual(mezclado, crudo) && igual(seccionesLegibles(mezclado), seccionesDelArchivo(remoto))) {
          c.lastSha = shaRemoto; c.huella = huellaDatos();
          await guardarBase(remoto);
        } else {
          await subir(c, token, shaRemoto);
        }
      }
    }
    c.ultimaSync = new Date().toISOString();
    guardarSyncConfig(c);
    state.syncEstado = { ok: true };
  } catch (e) {
    const status = e && e.status !== undefined ? e.status : 0;
    if (status === 0) state.syncEstado = { pendiente: true };
    else {
      state.syncEstado = { error: syncErrorTexto(status) };
      if (status === 401) tokenEnMemoria = null;
      if (status === "publico" || status === 404) { c.repoVerificado = false; guardarSyncConfig(c); }
    }
  } finally {
    syncEnCurso = false;
    render();
  }
}

/* Se llama despues de cada guardado local. */
function marcarCambioParaSync() {
  if (!syncActiva() || Date.now() < syncIgnorarCambiosHasta) return;
  const c = syncConfig();
  if (c.huella && !hayCambiosLocales(c)) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = null; sincronizar(); }, SYNC_DEBOUNCE_MS);
}

/* ---------- Configuracion (Opciones → Sincronizar con GitHub) ---------- */
function abrirSyncForm() {
  const c = syncConfig() || {};
  state.syncForm = { owner: c.owner || "", repo: c.repo || SYNC_REPO_DEFECTO, path: c.path || SYNC_ARCHIVO_DEFECTO, token: "", error: "", ocupado: false };
  render();
}
function cerrarSyncForm() { state.syncForm = null; render(); }

async function guardarSyncForm() {
  const f = state.syncForm;
  if (!f || f.ocupado) return;
  const es = LANG === "es";
  await migrarTokenPlano();
  const anterior = syncConfig() || {};
  const owner = String(f.owner || "").trim().replace(/^@/, "");
  const repo = String(f.repo || "").trim().replace(/\.git$/, "");
  const path = String(f.path || "").trim().replace(/^\/+/, "") || SYNC_ARCHIVO_DEFECTO;
  const tokenNuevo = String(f.token || "").trim();
  if (!owner || !repo) { f.error = es ? "Escribe tu usuario de GitHub y el repositorio privado." : "Enter your GitHub user and the private repository."; render(); return; }
  if (!puedeGuardarToken()) { f.error = syncErrorTexto(isAndroidShell() ? "apk" : "pin"); render(); return; }
  const token = tokenNuevo || (anterior.conToken ? await leerToken() : "");
  if (!token) { f.error = es ? "Pega el token de GitHub." : "Paste the GitHub token."; render(); return; }
  const destino = { owner, repo, path };
  f.ocupado = true; f.error = ""; render();
  try {
    await comprobarRepoPrivado(destino, token);
  } catch (e) {
    f.ocupado = false;
    f.error = !e || e.status === undefined ? (es ? "Sin conexión. Inténtalo cuando tengas internet." : "Offline. Try again when you're online.") : syncErrorTexto(e.status);
    render(); return;
  }
  if (tokenNuevo && !(await guardarToken(tokenNuevo))) {
    f.ocupado = false; f.error = es ? "No se pudo guardar el token. Desbloquea la app e inténtalo otra vez." : "Couldn't save the token. Unlock the app and try again.";
    render(); return;
  }
  const mismoDestino = anterior.owner === owner && anterior.repo === repo && (anterior.path || SYNC_ARCHIVO_DEFECTO) === path;
  const actual = syncConfig() || {};
  const nueva = { owner, repo, path, conToken: true, repoVerificado: true, tokenWeb: actual.tokenWeb };
  if (mismoDestino) Object.assign(nueva, { lastSha: anterior.lastSha || null, huella: anterior.huella || "", ultimaSync: anterior.ultimaSync });
  else await guardarBase(null);
  guardarSyncConfig(nueva);
  state.syncForm = null;
  await sincronizar();
}

async function desconectarSync() {
  borrarToken();
  guardarSyncConfig(null);
  await guardarBase(null);
  state.syncEstado = null; state.syncPregunta = null; state.syncForm = null;
  render();
}

async function syncUsarRemoto() { state.syncPregunta = null; await sincronizar({ decidido: true, usarRemoto: true }); }
async function syncSubirLocal() { state.syncPregunta = null; await sincronizar({ decidido: true, subirLocal: true }); }

/* ---------- Notas y alertas (las escribe el asistente en datos.json) ---------- */
function notasSinLeerIds() { return (state.notas || []).filter((n) => n && !n.leida && !n.oculta).map((n) => String(n.id)); }
function notasVisibles() {
  return (state.notas || []).filter((n) => n && !n.oculta)
    .sort((a, b) => {
      if (!!a.leida !== !!b.leida) return a.leida ? 1 : -1;
      if ((a.tipo === "alerta") !== (b.tipo === "alerta")) return a.tipo === "alerta" ? -1 : 1;
      return String(b.fecha || "").localeCompare(String(a.fecha || ""));
    });
}
function marcarNotaLeida(id) {
  const n = (state.notas || []).find((x) => String(x.id) === String(id));
  if (n) { n.leida = true; scheduleSave(); render(); }
}
function ocultarNota(id) {
  const n = (state.notas || []).find((x) => String(x.id) === String(id));
  if (n) { n.oculta = true; n.leida = true; scheduleSave(); render(); }
}
function toggleNotasTodas() { state.notasVerTodas = !state.notasVerTodas; render(); }

/* Trae cambios al volver a la app, al recuperar internet y cada 15 minutos. */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.screen === "app" && syncActiva()) sincronizar();
});
setInterval(() => { if (state.screen === "app" && syncActiva() && document.visibilityState === "visible") sincronizar(); }, 15 * 60 * 1000);
window.addEventListener("online", () => { if (state.screen === "app" && syncActiva()) sincronizar(); });
