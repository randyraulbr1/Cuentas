"use strict";

/* ---------- Sincronizacion con un repositorio privado de GitHub ----------
 * Todos los datos del perfil viven en un solo archivo JSON (ver DATOS.md).
 * La app lo lee y lo escribe en el repositorio que el usuario elija, con un
 * token que se guarda solo en este telefono (nunca en el codigo ni en el repo).
 * Otro asistente puede leer y cambiar ese archivo; la app trae los cambios al
 * abrirse, al volver a la app y cada 15 minutos.
 */

const SYNC_KEY_PREFIX = "305save:sync:";
const SYNC_DEBOUNCE_MS = 8000;
let syncTimer = null;
let syncEnCurso = false;
let syncIgnorarCambiosHasta = 0;

function syncKey() { return SYNC_KEY_PREFIX + (state.activeProfileId || ""); }

function syncConfig() {
  try { return JSON.parse(localStorage.getItem(syncKey()) || "null"); } catch (e) { return null; }
}

function guardarSyncConfig(cfg) {
  try {
    if (cfg) localStorage.setItem(syncKey(), JSON.stringify(cfg));
    else localStorage.removeItem(syncKey());
  } catch (e) {}
}

// Huella de los datos para saber si cambiaron desde la ultima sincronizacion.
function huellaDatos() {
  const txt = JSON.stringify(buildUserPayload());
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return txt.length + ":" + h.toString(36);
}
function hayCambiosLocales(c) { return huellaDatos() !== c.huella; }

function syncActiva() {
  const c = syncConfig();
  return !!(c && c.owner && c.repo && c.token);
}

/* Archivo de datos: el mismo sobre que el respaldo, con tipo "datos". */
function archivoDatos(actualizado) {
  return {
    app: "305 Save", tipo: "datos", formato: 1, version: APP_VERSION,
    actualizado: actualizado || new Date().toISOString(), actualizadoPor: "app",
    datos: buildUserPayload(),
  };
}

function utf8ABase64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64AUtf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function syncUrl(c) {
  const ruta = String(c.path || "datos.json").split("/").map(encodeURIComponent).join("/");
  return "https://api.github.com/repos/" + encodeURIComponent(c.owner) + "/" + encodeURIComponent(c.repo) + "/contents/" + ruta;
}

async function githubPedir(c, metodo, cuerpo) {
  const url = syncUrl(c) + (metodo === "GET" ? "?t=" + Date.now() : "");
  const res = await fetch(url, {
    method: metodo,
    cache: "no-store",
    headers: Object.assign({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + c.token,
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
  if (status === 409) return es ? "El archivo cambió mientras se guardaba. Vuelve a sincronizar." : "The file changed while saving. Sync again.";
  if (status === 0) return es ? "Sin conexión. Se sincroniza cuando vuelva el internet." : "Offline. It will sync when you're back online.";
  return (es ? "No se pudo sincronizar (error " : "Couldn't sync (error ") + status + ").";
}

/* Une las notas de los dos lados por id: no se pierde ninguna y "leida" gana. */
function unirNotas(locales, remotas) {
  const mapa = new Map();
  (Array.isArray(remotas) ? remotas : []).forEach((n) => { if (n && n.id) mapa.set(n.id, Object.assign({}, n)); });
  (Array.isArray(locales) ? locales : []).forEach((n) => {
    if (!n || !n.id) return;
    const r = mapa.get(n.id);
    if (r) { r.leida = !!(r.leida || n.leida); if (n.oculta) r.oculta = true; }
    else mapa.set(n.id, Object.assign({}, n));
  });
  return Array.from(mapa.values());
}

/* Escribe datos que vinieron del repositorio como si fueran un respaldo restaurado. */
async function aplicarDatosRemotos(datos) {
  if (saveTimeout) { clearTimeout(saveTimeout); saveTimeout = null; }
  syncIgnorarCambiosHasta = Date.now() + 3000;
  try { await idbSet(dataKeyV3(state.activeProfileId), datos); } catch (e) {
    try { localStorage.setItem(dataKeyV3(state.activeProfileId), JSON.stringify(datos)); } catch (e2) {}
  }
  const tab = state.activeTab;
  await enterProfile(state.activeProfileId);
  state.activeTab = tab;
  syncIgnorarCambiosHasta = Date.now() + 1500;
  render();
}

async function subirDatos(c, sha) {
  const archivo = archivoDatos();
  const r = await githubPedir(c, "PUT", {
    message: "305 Save: datos actualizados desde la app",
    content: utf8ABase64(JSON.stringify(archivo, null, 2)),
    sha: sha || undefined,
  });
  if (r.status === 200 || r.status === 201) {
    c.lastSha = r.json && r.json.content ? r.json.content.sha : null;
    c.huella = huellaDatos();
    return true;
  }
  throw Object.assign(new Error("put"), { status: r.status });
}

/* Trae los cambios del repositorio y sube los del telefono.
 * - Si solo cambio el repositorio: se usan sus datos.
 * - Si solo cambio el telefono: se suben.
 * - Si cambiaron los dos: gana el telefono, las notas se unen, y la version
 *   anterior del repositorio queda en el historial de GitHub.
 */
async function sincronizar(opts) {
  opts = opts || {};
  const c = syncConfig();
  if (!c || !c.token || !c.owner || !c.repo || !state.activeProfileId || syncEnCurso) return;
  if (navigator.onLine === false) { state.syncEstado = { error: syncErrorTexto(0) }; render(); return; }
  syncEnCurso = true;
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  state.syncEstado = Object.assign({}, state.syncEstado, { ocupado: true, error: "" });
  try {
    const r = await githubPedir(c, "GET");
    if (r.status === 404) {
      // Puede ser que el archivo no exista todavia (repo vacio o sin datos.json).
      const repo = await fetch("https://api.github.com/repos/" + encodeURIComponent(c.owner) + "/" + encodeURIComponent(c.repo), {
        headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + c.token }, cache: "no-store",
      });
      if (repo.status !== 200) throw Object.assign(new Error("repo"), { status: repo.status });
      await subirDatos(c, null);
    } else if (r.status !== 200) {
      throw Object.assign(new Error("get"), { status: r.status });
    } else {
      const shaRemoto = r.json.sha;
      let remoto = null;
      try { remoto = JSON.parse(base64AUtf8(r.json.content)); } catch (e) { remoto = null; }
      const remotoValido = !!(remoto && remoto.datos && typeof remoto.datos === "object");
      if (!c.lastSha && remotoValido && !opts.primeraVezDecidida) {
        // Primera conexion y el repositorio ya tiene datos: el usuario decide.
        state.syncPregunta = { fecha: remoto.actualizado || "" };
        syncEnCurso = false;
        state.syncEstado = { ocupado: false };
        render();
        return;
      }
      const cambiosLocales = hayCambiosLocales(c);
      if (opts.usarRemoto && remotoValido) {
        await aplicarDatosRemotos(remoto.datos);
        c.lastSha = shaRemoto; c.huella = huellaDatos();
      } else if (shaRemoto === c.lastSha || !remotoValido || opts.subirLocal) {
        if (cambiosLocales || opts.subirLocal || !remotoValido) await subirDatos(c, shaRemoto);
      } else if (!cambiosLocales) {
        await aplicarDatosRemotos(remoto.datos);
        c.lastSha = shaRemoto; c.huella = huellaDatos();
      } else {
        state.notas = unirNotas(state.notas, remoto.datos.notas);
        syncIgnorarCambiosHasta = Date.now() + 1500;
        await saveUserDataNow();
        await subirDatos(c, shaRemoto);
      }
    }
    c.ultimaSync = new Date().toISOString();
    guardarSyncConfig(c);
    state.syncEstado = { ok: true };
  } catch (e) {
    const status = e && e.status !== undefined ? e.status : 0;
    state.syncEstado = { error: syncErrorTexto(status) };
    if (status === 409) { c.lastSha = null; guardarSyncConfig(c); }
  } finally {
    syncEnCurso = false;
  }
  render();
}

/* Se llama despues de cada guardado local. */
function marcarCambioParaSync() {
  if (!syncActiva() || Date.now() < syncIgnorarCambiosHasta) return;
  if (!hayCambiosLocales(syncConfig())) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = null; sincronizar(); }, SYNC_DEBOUNCE_MS);
}

/* ---------- Pantalla de configuracion (Opciones → Sincronizar) ---------- */
function abrirSyncForm() {
  const c = syncConfig() || {};
  state.syncForm = { owner: c.owner || "", repo: c.repo || "", path: c.path || "datos.json", token: "", error: "" };
  render();
}
function cerrarSyncForm() { state.syncForm = null; render(); }

async function guardarSyncForm() {
  const f = state.syncForm;
  if (!f) return;
  const anterior = syncConfig() || {};
  const owner = String(f.owner || "").trim();
  const repo = String(f.repo || "").trim().replace(/\.git$/, "");
  const path = String(f.path || "").trim().replace(/^\/+/, "") || "datos.json";
  const token = String(f.token || "").trim() || anterior.token || "";
  if (!owner || !repo || !token) {
    f.error = LANG === "es" ? "Escribe tu usuario de GitHub, el repositorio y el token." : "Enter your GitHub user, the repository and the token.";
    render(); return;
  }
  const mismoDestino = anterior.owner === owner && anterior.repo === repo && (anterior.path || "datos.json") === path;
  guardarSyncConfig({ owner, repo, path, token, lastSha: mismoDestino ? anterior.lastSha : null, huella: mismoDestino ? anterior.huella : "" });
  state.syncForm = null;
  await sincronizar();
}

function desconectarSync() {
  guardarSyncConfig(null);
  state.syncEstado = null; state.syncPregunta = null; state.syncForm = null;
  render();
}

async function syncUsarRemoto() { state.syncPregunta = null; await sincronizar({ primeraVezDecidida: true, usarRemoto: true }); }
async function syncSubirLocal() { state.syncPregunta = null; await sincronizar({ primeraVezDecidida: true, subirLocal: true }); }

/* ---------- Notas y alertas (las escribe el asistente en el archivo de datos) ---------- */
function notasVisibles() {
  return (state.notas || []).filter((n) => n && !n.oculta)
    .sort((a, b) => {
      if (!!a.leida !== !!b.leida) return a.leida ? 1 : -1;
      if ((a.tipo === "alerta") !== (b.tipo === "alerta")) return a.tipo === "alerta" ? -1 : 1;
      return String(b.fecha || "").localeCompare(String(a.fecha || ""));
    });
}
function marcarNotaLeida(id) {
  const n = (state.notas || []).find((x) => x.id === id);
  if (n) { n.leida = true; scheduleSave(); render(); }
}
function ocultarNota(id) {
  const n = (state.notas || []).find((x) => x.id === id);
  if (n) { n.oculta = true; n.leida = true; scheduleSave(); render(); }
}
function toggleNotasTodas() { state.notasVerTodas = !state.notasVerTodas; render(); }

/* Trae cambios al volver a la app y cada 15 minutos. */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.screen === "app" && syncActiva()) sincronizar();
});
setInterval(() => { if (state.screen === "app" && syncActiva() && document.visibilityState === "visible") sincronizar(); }, 15 * 60 * 1000);
window.addEventListener("online", () => { if (state.screen === "app" && syncActiva()) sincronizar(); });
