# 305 Save: guía completa para el asistente de IA

Escrita a partir del código de la app versión **v193** (repositorio `randyraulbr1/Cuentas`, 13 dic 2026). Todos los nombres, montos e ids de los ejemplos son inventados.

Esta guía es para el asistente que lee y escribe el archivo `datos.json` del repositorio privado de datos. Explica qué hace la app, qué guarda, cómo calcula cada cifra, cómo mezcla los cambios y cómo escribir sin romper nada.

---

## 1. Qué es 305 Save

- App de finanzas personales en español (también tiene inglés). Funciona como página web instalable (PWA, GitHub Pages) y como app de Android (un APK que abre la misma web dentro de la app, con PIN y huella nativos).
- **No se conecta a ningún banco ni servidor.** Todo lo escribe el usuario a mano (o lo escribe el asistente en `datos.json`). Antes usaba Plaid; ya no.
- Los datos viven en el teléfono (IndexedDB, base `cuentas-claras-db`, almacén `kv`, clave `cuentas-claras:datos-v3:<idPerfil>`).
- Tiene **perfiles**. Cada perfil tiene sus propios datos y su propia conexión de sincronización. Un `datos.json` corresponde a un perfil.
- Puede tener **PIN de 6 dígitos** y huella. Con la app bloqueada no sincroniza.
- **Sincronización:** si el usuario la activa (Opciones → Sincronizar con GitHub), la app guarda una copia de todo en un solo archivo `datos.json` en la raíz de un repositorio **privado** de GitHub. La app se niega a usar un repositorio público. En la app vienen por defecto el repositorio `305-datos` y el archivo `datos.json`, pero el usuario puede escribir otro nombre; usa el que esté configurado (el de Randy se llama `305datos`).
- Moneda: dólar o euro (ajuste del teléfono, no va en el archivo). Los montos del archivo son números sin símbolo.

---

## 2. Pantallas y qué muestra cada una

La barra de abajo tiene 5 botones (el usuario puede cambiar el orden): **Pagos, Trabajo, Inicio, Tarjetas, Opciones**.

### 2.1 Inicio

De arriba abajo:

1. **Tarjeta principal "En la mano"** (desde v192; antes era "Patrimonio neto")
   - En la mano = **débito + ahorro + efectivo**, sin restar nada.
     - Débito = suma de las cuentas de débito (`type: "depository"` y `subtype` `"checking"`, vacío, `"cash management"` o `"prepaid"`). Usa `balance_available` si existe, si no `balance_current`. Los saldos negativos cuentan como 0.
     - Ahorro y efectivo = suma de las cuentas de ahorro (`subtype: "savings"`, negativos cuentan 0) **+** `ahorroActual` (efectivo ahorrado aparte).
   - Debajo muestra por separado "Débito" y "Ahorro y efectivo".
   - Botones rápidos **+ Gasto** y **+ Ingreso**.
   - **Bloque "Deudas"** justo debajo: el total que se debe en tarjetas de crédito y cada tarjeta con su balance (`balance_current`, negativos cuentan 0) y su color. Tocar una tarjeta abre su ficha.
   - **Los préstamos a plazos (como el del carro) no entran en ninguno de los dos bloques.** Siguen aparte, en Pagos → Pagos a plazos.
2. Aviso de APK nuevo (solo en Android, si hay una versión nueva).
3. **Notas y alertas** (las que escribe el asistente; ver sección 6). Muestra hasta 5 sin leer; "Ver todas" muestra hasta 50.
4. **Mis cuentas**: lista de cuentas de débito, ahorro y tarjetas con su saldo y su color. Tocar una abre su ficha para editarla.
5. Recordatorio de respaldo (si hay datos y no se copió un respaldo en 30 días).
6. **Qué hacer ahora**: consejos automáticos calculados por la app.
7. **Tu semana**: gastado esta semana (lunes a domingo), barras por día, comparación con la semana anterior y la categoría con más gasto. Solo cuenta movimientos negativos que no son pagos de tarjeta.
8. Cuadros de resumen: Débito, Debes en tarjetas, Ahorrado, Disponible este mes, Próximo pago (día de cobro del usuario).
9. **Este mes** (si sobra dinero): cuánto se gastó en gustos contra lo sugerido (20 % del débito), ahorro sugerido, botón para sumar ahorro en efectivo, historial de ahorro por mes.
10. **Próximos pagos**: cuotas de préstamos y fechas de pago de tarjetas, ordenados por fecha.
11. **Objetivo**: una sola meta de ahorro (`goals`, máximo 1) con barra de progreso contra el ahorro total.

"Disponible este mes" = ingreso del mes − pagos fijos − cuotas de préstamos. El ingreso del mes sale de los movimientos positivos del mes; si no hay, del ingreso escrito a mano (`ingreso` o `ingresosLog`).

### 2.2 Pagos

1. **Suscripciones y pagos fijos** (`subs`): renta, luz, streaming, etc. Cada uno tiene nombre, monto, categoría, ícono (52 para elegir), día de cobro y estado **Pagado / Pendiente** del mes.
   - Al tocar Pagado, el usuario elige de dónde salió el dinero; si fue del débito, se resta de la primera cuenta de débito.
   - La app marca sola un pago fijo como pagado si encuentra un gasto de este mes que coincide (monto parecido con ±10 % o ±3, y mismo comercio, nombre parecido o misma categoría). Si la coincidencia es dudosa, lo marca "revisar".
   - Total de pagos fijos y cuántos van pagados.
   - **Este mes** (desde v193), debajo del total: desglose con **Pagos fijos**, **Cuotas de préstamos** (`montoPago` de cada préstamo con saldo, o pagado este mes) y **Mínimos de tarjetas** (`liab_pago_minimo` de cada tarjeta con balance, o pagada este mes), y el **Total a pagar este mes** que suma los tres, con "Ya pagado este mes" y "Aún debes pagar este mes".
     - Cada línea dice Pagado, Pendiente o "Falta $X". Pago fijo pagado = `pagadoMes` es el mes actual. Cuota pagada = `ultimoPago` (o un pago en `pagosRealizados`) cae en el mes actual. Mínimo de tarjeta = suma de los pagos a esa tarjeta este mes (movimientos con `tarjeta_id`) contra su mínimo.
     - Un pago fijo con el mismo nombre que un préstamo o una tarjeta no se suma dos veces; la app avisa cuál.
     - Es solo visual: no guarda nada nuevo en `datos.json` y no cambia "Disponible este mes" de Inicio. Para marcar algo como pagado se usan los mismos datos de siempre.
   - En modo pareja, cada pago fijo puede ser del usuario o de la pareja.
2. **Pagos a plazos** (`loans`): préstamos por cuotas (carro, etc.). Saldo, monto original, cuota, tasa de interés anual, frecuencia (semanal, quincenal, mensual), fecha del último pago, pago automático, progreso pagado, próxima fecha, cuántos pagos faltan e interés estimado. Botón para registrar un pago (el interés del periodo se calcula y solo el resto baja el saldo).
   - **Pago automático:** si `automatico` es `true`, cada vez que se abre la app se aplican solas las cuotas cuyas fechas ya pasaron y se resta el dinero del débito (o del ahorro, según `fuenteAutomatica`).
3. **Suscripciones detectadas**: cargos repetidos que la app encuentra en los movimientos, con botón para agregarlos o descartarlos.
4. **Historial** (desplegable): compras y recibidos por mes, con buscador y filtro por categoría. Tocar un movimiento abre su detalle (editar, borrar, nota, marcarlo como pago fijo o como pago a plazos).
5. **Análisis** (desplegable): gráfica de entradas y salidas por día, semana o mes; costo de las suscripciones al año.

### 2.3 Trabajo

- **Mi trabajo**: nombre, tipo (W-2 o 1099), pago por hora, pago mínimo por día, horas extra después de N horas y su multiplicador, % de impuestos estimado, frecuencia y día de pago, si el descanso se paga, límite del break (30 min por defecto), horas tras las que el turno se cierra solo (8 por defecto; vacío o 0 = nunca), horario semanal con recordatorios de entrada y salida.
- **Reloj de turno**: Empezar trabajo, Empezar break, Terminar break, Terminar trabajo. El break se cierra solo al llegar al límite. El turno se cierra solo al llegar a las horas máximas.
- **Calendario** del mes para agregar o quitar turnos escribiendo horas (también "tiempo y medio").
- Totales de la semana, quincena y mes: horas, horas extra, bruto y neto estimado. "Pendiente de pago" = neto de los turnos que aún no están pagados.
- **Pagos recibidos** (`pagosTrabajo`): el usuario registra un cheque, elige qué turnos cubre y esos turnos pasan a "pagado". El neto se suma al ingreso del mes.

Pago de un turno = horas × pago por hora (las horas pasadas del umbral se pagan con el multiplicador), mínimo el pago por día si existe, más propinas y bonos. Un turno de "tiempo y medio" paga todas sus horas × 1.5. Si el descanso no se paga, el tiempo de break se resta de las horas.

### 2.4 Tarjetas

- **Tus tarjetas**: tarjetas de crédito con aspecto realista, apiladas y expandibles. Cada una usa su color (`color`) o uno de los colores de siempre. Muestra lo que se debe, el límite, el uso en %, el crédito disponible, el pago mínimo, el APR y la fecha de pago. Botón para pagar la tarjeta (crea un movimiento de pago).
- Estadísticas: deuda total, uso total, pagos mínimos, interés estimado del mes.
- **Orden recomendado**: primero las tarjetas con uso mayor al 30 %, luego las de APR más alto. Calcula un pago extra seguro = débito + ahorro − pagos fijos pendientes − 300.
- Calculadora de deudas (avalancha o bola de nieve) con tarjetas y préstamos.

### 2.5 Opciones

Seguridad local (PIN, huella, bloquear, cambiar PIN), orden de los botones, preferencias (tema claro/oscuro, idioma, moneda, tamaño de texto, objetivo financiero, % de ahorro), modo pareja, **Sincronizar con GitHub**, Datos (copiar respaldo, restaurar respaldo, actualizar la app).

---

## 3. El archivo `datos.json` (formato 2)

Un solo objeto JSON. Tiene tres partes:

1. **Cabecera** (información).
2. **Secciones legibles**: `suscripciones`, `deudas`, `ahorros`, `pagosDelMes`, `turnos`, `turnoActivo`. La app las genera desde sus datos. Algunas se pueden cambiar (ver tablas).
3. **`notas`** (avisos del asistente) e **`interno`** (la copia completa de todos los datos de la app).

### 3.1 Ejemplo completo y corto

```json
{
  "app": "305 Save",
  "tipo": "datos",
  "formato": 2,
  "version": "v192",
  "actualizado": "2026-12-13T12:00:00.000Z",
  "actualizadoPor": "app",
  "suscripciones": [
    { "id": "id_1765600000000_1", "nombre": "StreamFlix", "monto": 15.49, "diaCobro": 12, "fechaCobro": "2026-12-12", "pagado": false }
  ],
  "deudas": [
    { "id": "id_1765600000000_2", "tipo": "tarjeta", "nombre": "Tarjeta Azul", "balance": 820.5, "pagoMinimo": 35, "fechaVencimiento": "2026-12-20" },
    { "id": "id_1765600000000_3", "tipo": "prestamo", "nombre": "Carro", "balance": 9400, "pagoMinimo": 310, "fechaVencimiento": "2026-12-28" }
  ],
  "ahorros": {
    "total": 1500,
    "cuentas": [ { "id": "id_1765600000000_4", "nombre": "Ahorro", "saldo": 1200 } ],
    "ahorroAparte": 300,
    "meta": 5000
  },
  "pagosDelMes": {
    "mes": "2026-12",
    "lista": [ { "nombre": "StreamFlix", "monto": 15.49, "fecha": "2026-12-12", "pagado": false } ],
    "totalPagado": 0,
    "totalPendiente": 15.49
  },
  "turnos": [
    { "id": "id_1765600000000_5", "fecha": "2026-12-12", "inicio": "2026-12-12T14:00:00.000Z", "fin": "2026-12-12T22:30:00.000Z", "horas": 8, "propinas": 40, "notas": "" }
  ],
  "turnoActivo": null,
  "notas": [
    { "id": "2026-12-13-tarjeta-azul", "fecha": "2026-12-13", "tipo": "alerta", "titulo": "Pago de Tarjeta Azul", "texto": "Vence el 20. Mínimo $35.", "leida": false }
  ],
  "interno": { "...": "ver sección 3.4" }
}
```

### 3.2 Cabecera

| campo | tipo | ejemplo | nota |
|---|---|---|---|
| `app` | texto | `"305 Save"` | obligatorio, siempre igual |
| `tipo` | texto | `"datos"` | siempre igual |
| `formato` | número | `2` | siempre 2 |
| `version` | texto | `"v192"` | versión de la app que escribió; solo informativo |
| `actualizado` | fecha ISO | `"2026-12-13T12:00:00.000Z"` | solo informativo; ponla al escribir |
| `actualizadoPor` | texto | `"app"` o `"asistente"` | solo informativo; pon `"asistente"` |

### 3.3 Secciones legibles

**Regla general:** la app solo toma de una sección legible los campos que **cambiaron** respecto a la última versión que ella misma sincronizó. Lo que no está en la columna "la app lo toma" se ignora: la app lo vuelve a calcular.

#### `suscripciones` (lista) — pagos fijos y suscripciones

| campo | tipo | ejemplo | la app lo toma | se guarda en `interno.subs` como |
|---|---|---|---|---|
| `id` | texto | `"id_1765600000000_1"` | sí, para identificarla | `id` |
| `nombre` | texto | `"StreamFlix"` | sí (obligatorio para crear) | `nombre` |
| `monto` | número | `15.49` | sí | `monto` (texto) |
| `diaCobro` | número 1–31 o null | `12` | sí | `diaPago` (texto) |
| `fechaCobro` | `"AAAA-MM-DD"` o null | `"2026-12-12"` | no, se calcula | — |
| `pagado` | bool | `true` | sí | `pagadoMes` = mes actual (`"2026-12"`) o `""` |

- Una suscripción nueva (un `id` que no existe, o sin `id`) se crea con categoría `"otro"` e ícono `"receipt"`. Si no trae `id`, la app le pone uno. Para elegir categoría e ícono, créala en `interno.subs`.
- Marcar `pagado: true` aquí **no resta dinero de ninguna cuenta**; solo la marca.

#### `deudas` (lista) — tarjetas de crédito y préstamos

| campo | tipo | ejemplo | la app lo toma |
|---|---|---|---|
| `id` | texto | `"id_1765600000000_2"` | sí, para identificarla |
| `tipo` | `"tarjeta"` o `"prestamo"` | `"tarjeta"` | sí (sin `"prestamo"` se trata como tarjeta) |
| `nombre` | texto | `"Tarjeta Azul"` | sí (obligatorio para crear) |
| `balance` | número | `820.5` | sí: lo que se debe |
| `pagoMinimo` | número o null | `35` | sí: tarjeta → pago mínimo; préstamo → cuota |
| `fechaVencimiento` | `"AAAA-MM-DD"` o null | `"2026-12-20"` | solo en tarjetas; en préstamos se calcula |

- Tarjeta: se guarda en `interno.cuentasLocales` (`name`, `balance_current`, `liab_pago_minimo`, `liab_fecha_limite`). Al cambiar `fechaVencimiento`, el día de ese mes pasa a ser el día de pago fijo (`dia_pago`), y la app avanza la fecha sola cada mes.
- Préstamo: se guarda en `interno.loans` (`nombre`, `saldoTotal`, `montoPago`). Si es nuevo, `montoOriginal` = `balance`.
- Límite, APR, color, tasa, frecuencia y fecha del último pago **no** están aquí: se cambian en `interno`.

#### `ahorros` (objeto)

| campo | tipo | ejemplo | la app lo toma |
|---|---|---|---|
| `total` | número | `1500` | no, se calcula (cuentas de ahorro + ahorro aparte) |
| `cuentas` | lista de `{ id, nombre, saldo }` | ver ejemplo | sí: `nombre` y `saldo` de cuentas que **ya existen** |
| `ahorroAparte` | número | `300` | sí → `interno.ahorroActual` (efectivo ahorrado fuera de cuentas) |
| `meta` | número o null | `5000` | sí → `interno.metaAhorro` |

- No se puede crear una cuenta de ahorro aquí: una cuenta nueva va en `interno.cuentasLocales`.
- `meta` es una meta antigua que solo usan los consejos. La meta que se ve en Inicio ("Objetivo") está en `interno.goals`.

#### `pagosDelMes` (objeto) — solo lectura

Resumen calculado de las suscripciones del mes: `mes`, `lista` (`nombre`, `monto`, `fecha`, `pagado`), `totalPagado`, `totalPendiente`. Cambiarlo no hace nada.

#### `turnos` (lista) — solo lectura

`{ id, fecha, inicio, fin, horas, propinas, notas }`. **La app no lee cambios de esta sección.** Para agregar o corregir un turno, cámbialo en `interno.turnos`.

#### `turnoActivo` — solo lectura

`null` o `{ inicio, enBreak }` si el usuario está trabajando ahora.

### 3.4 `interno`: la copia completa

Es exactamente lo que la app guarda en el teléfono (menos `notas`, que van arriba). Todo campo nuevo o desconocido se conserva tal cual. Los montos en `interno` a veces son texto (`"15.49"`) y a veces número; la app acepta los dos.

#### Claves de `interno`

| clave | qué es | ¿la usa la app hoy? |
|---|---|---|
| `cuentasLocales` | cuentas de débito, ahorro y tarjetas | sí |
| `movimientos` | gastos, ingresos y pagos de tarjeta | sí |
| `subs` | suscripciones y pagos fijos | sí |
| `loans` | pagos a plazos (préstamos) | sí |
| `ahorroActual` | efectivo ahorrado aparte (texto o número) | sí |
| `metaAhorro` | meta de ahorro antigua | solo en consejos |
| `goals` | meta de ahorro de Inicio (máximo 1) | sí |
| `job` | configuración del trabajo | sí |
| `turnos` | turnos cerrados | sí |
| `turnoActivo` | turno en curso o `null` | sí |
| `pagosTrabajo` | cheques recibidos del trabajo | sí |
| `ingreso` | ingreso mensual escrito a mano (texto) | sí, si no hay movimientos de ingreso |
| `ingresosLog` | pagos recibidos escritos a mano `{ id, monto, month: "AAAA-MM" }` | sí, igual que `ingreso` |
| `payFrequency` | `"semanal"`, `"quincenal"` o `"mensual"` (cobro del usuario) | sí |
| `ultimoPago` | `"AAAA-MM-DD"` del último cobro | sí (Próximo pago) |
| `proximoPagoAjuste` | `"AAAA-MM-DD"` si el usuario corrigió la fecha del próximo cobro | sí |
| `savingsRate` | % de ahorro elegido (número) | sí |
| `history` | resumen guardado por mes `{ month, ingreso, comprometido, ratio, ahorro, insuficiente, status }` | sí |
| `notasTransacciones` | notas del usuario por movimiento `{ "<idMovimiento>": "texto" }` | sí |
| `categoriaAprendida` | categorías que el usuario corrigió por comercio | sí |
| `suscripcionesManuales`, `suscripcionesFrecuencia`, `suscripcionesCanceladas`, `suscripcionesIgnoradas` | ajustes de "Suscripciones detectadas" | sí |
| `coupleMode`, `coupleNameSelf`, `coupleNamePartner`, `accountOwner` | modo pareja (`accountOwner`: `{ "<account_id>": "self" o "partner" }`) | sí |
| `consentimientoAceptado`, `consentimientoFecha` | aviso aceptado | sí |
| `cards`, `debito`, `cash`, `bankTransactions`, `gastosFijosReconocidos` | datos de versiones viejas | no tocar |

#### Cuenta (`interno.cuentasLocales[]`)

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `account_id` | texto | `"id_1765600000000_2"` | sí | único, no cambia nunca |
| `name` | texto | `"Tarjeta Azul"` | sí | nombre visible |
| `mask` | texto | `"4821"` | no | últimos 4 dígitos (solo eso) |
| `type` | `"depository"` o `"credit"` | `"credit"` | sí | |
| `subtype` | `"checking"`, `"savings"` o `"credit card"` | `"credit card"` | sí | débito, ahorro o tarjeta |
| `balance_current` | número | `820.5` | sí | débito/ahorro: saldo. Tarjeta: lo que se debe (positivo) |
| `balance_available` | número o null | `820.5` | no | débito/ahorro: si existe, se usa primero. **Si cambias el saldo de una cuenta de débito o ahorro, cambia los dos.** Tarjeta: `null` |
| `balance_limit` | número o null | `2000` | no | límite de la tarjeta |
| `liab_apr` | número o null | `24.99` | no | APR % |
| `liab_pago_minimo` | número o null | `35` | no | pago mínimo |
| `liab_fecha_limite` | `"AAAA-MM-DD"` o null | `"2026-12-20"` | no | próxima fecha de pago |
| `dia_pago` | número 1–31 o null | `20` | no | si existe, la app recalcula `liab_fecha_limite` cada vez que abre |
| `color` | `"#RRGGBB"` | `"#0E7C66"` | no | color de la cuenta o tarjeta; sin él se usa el de siempre. Un valor inválido se ignora |

Colores que ofrece la app: `#1B4E8C`, `#B3202E`, `#6E7681`, `#0E7C66`, `#5B3A9E`, `#111111`, `#C2185B`, `#E65100`, `#B08D2E`, `#00838F` (acepta cualquier `#RRGGBB`).

#### Movimiento (`interno.movimientos[]`)

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `id` | texto | `"ia_2026-12-13_super"` | sí | único |
| `fecha` | `"AAAA-MM-DD"` | `"2026-12-13"` | sí | |
| `descripcion` | texto | `"Supermercado"` | sí | |
| `merchant_name` | texto | `"Supermercado"` | sí | igual que `descripcion` |
| `monto` | número | `-54.3` | sí | negativo = gasto, positivo = ingreso |
| `categoria` | texto | `"supermercado"` | sí | ver lista abajo |
| `account_id` | texto o null | `"id_1765600000000_6"` | no | cuenta de donde sale o entra |
| `account_name`, `account_mask` | texto | `"Débito"`, `"1234"` | no | copia del nombre y máscara de la cuenta |
| `ajustaSaldo` | bool | `true` | sí | ¿ya se aplicó al saldo de `account_id`? |
| `tarjeta_id` | texto o null | `null` | no | solo en pagos a una tarjeta |
| `ajustaTarjeta` | bool | `false` | no | ¿ya se restó de lo que se debe en `tarjeta_id`? |
| `pendiente` | bool | `false` | no | |
| `manual` | bool | `true` | no | escrito a mano |
| `importado` | bool | — | no | venía de un CSV o del banco viejo |

Categorías de gasto: `supermercado`, `restaurantes`, `gasolina`, `transporte`, `hipoteca_renta`, `electricidad`, `agua`, `internet`, `telefono`, `seguros`, `farmacia`, `compras`, `streaming`, `suscripciones`, `amazon`, `walmart`, `costco`, `target`, `tarjeta_credito`, `transferencias`, `otros`.
Categorías de ingreso: `salario`, `depositos`, `transferencias`, `otros`.

**Los saldos se guardan ya ajustados.** La app no recalcula saldos desde los movimientos. Si agregas un movimiento con `ajustaSaldo: true`, tú cambias el saldo de la cuenta:
- Cuenta de débito o ahorro: saldo nuevo = saldo + `monto` (en `balance_current` y `balance_available`).
- Tarjeta (gasto hecho con la tarjeta, `account_id` = la tarjeta): lo que se debe = `balance_current` − `monto` (un gasto de −50 sube la deuda 50).
- Pago a tarjeta (`tarjeta_id` + `ajustaTarjeta: true`): lo que se debe en esa tarjeta baja `|monto|` (mínimo 0), y la cuenta de `account_id` baja como un gasto.

Si no quieres tocar saldos, pon `ajustaSaldo: false` y `ajustaTarjeta: false`. La app usa esos campos cuando el usuario edita o borra el movimiento, para deshacer el efecto; si dicen `true` sin que el saldo haya cambiado, al borrar el movimiento el saldo queda mal.

Los pagos de tarjeta (`categoria: "tarjeta_credito"` o con `tarjeta_id`) no cuentan como gasto en los resúmenes, porque el gasto ya se contó al usar la tarjeta.

#### Suscripción o pago fijo (`interno.subs[]`)

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `id` | texto | `"ia_sub_gym"` | sí | único |
| `nombre` | texto | `"Gimnasio"` | sí | |
| `monto` | texto | `"29.99"` | sí | |
| `categoria` | texto | `"gym"` | sí | `renta`, `luz`, `agua`, `gas`, `wifi`, `telefono`, `carro`, `seguro`, `gym`, `streaming`, `entretenimiento`, `salud`, `otro` |
| `icono` | texto | `"dumbbell"` | no | uno de los 52 íconos (lista abajo); sin él usa el de la categoría |
| `diaPago` | texto `"1"`–`"31"` o `""` | `"5"` | no | día de cobro |
| `pagadoMes` | `"AAAA-MM"`, `""` o null | `"2026-12"` | no | último mes pagado |
| `pagadoFuente` | `"debito"`, `"ahorro"`, `"cash"`, `"banco"`, `"ninguno"` o null | `"debito"` | no | de dónde salió el pago |
| `pagadoMonto` | texto o null | `"29.99"` | no | cuánto se pagó |
| `owner` | `"self"` o `"partner"` | — | no | modo pareja |
| `merchantKey`, `matchedBankTxId`, `needsReview` | — | — | no | los pone la app al relacionarla con un movimiento |

Íconos: `home`, `bulb`, `droplet`, `flame`, `wifi`, `router`, `phone`, `tv`, `clapper`, `music`, `gamepad`, `cloud`, `book`, `car`, `bus`, `train`, `fuel`, `shield`, `medcross`, `pill`, `tooth`, `dumbbell`, `barbell`, `cart`, `store`, `utensils`, `coffee`, `paw`, `dog`, `baby`, `scissors`, `shirt`, `sofa`, `leaf`, `gift`, `church`, `cap`, `briefcase`, `tools`, `hammer`, `key`, `lock`, `globe`, `camera`, `printer`, `plug`, `box`, `scale`, `chart2`, `card`, `bills`, `tag`.

#### Préstamo a plazos (`interno.loans[]`)

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `id` | texto | `"ia_loan_moto"` | sí | único |
| `nombre` | texto | `"Moto"` | sí | |
| `saldoTotal` | texto | `"4200"` | sí | lo que falta |
| `montoOriginal` | texto | `"6000"` | no | para la barra de progreso |
| `montoPago` | texto | `"180"` | sí | cuota |
| `tasa` | texto | `"7.5"` | no | interés anual % |
| `frecuencia` | `"semanal"`, `"quincenal"` o `"mensual"` | `"mensual"` | sí | |
| `ultimoPago` | `"AAAA-MM-DD"` o `""` | `"2026-11-15"` | no | sin esta fecha no hay "próximo pago" |
| `automatico` | bool | `false` | sí | **si es `true`, la app cobra sola las cuotas vencidas** |
| `fuenteAutomatica` | `"debito"` o `"ahorro"` | `"debito"` | sí | de dónde salen las cuotas automáticas |
| `pagosRealizados` | lista | ver abajo | sí (puede ser `[]`) | más nuevo primero, máximo 120 |

Pago realizado: `{ "id": "ia_pago_1", "fecha": "2026-12-15", "monto": 180, "interes": 26.25, "principal": 153.75, "saldo": 4046.25 }`.
Cómo calcula la app un pago: interés del periodo = saldo × tasa / 100 / (52, 26 o 12); lo pagado primero cubre ese interés y el resto (principal) baja el saldo.

#### Meta (`interno.goals[]`, máximo 1)

`{ "id": "ia_meta_1", "nombre": "Fondo de emergencia", "montoObjetivo": "3000", "montoActual": "" }`. El progreso se mide contra el ahorro total, no contra `montoActual`.

#### Trabajo (`interno.job`)

| campo | ejemplo | nota |
|---|---|---|
| `nombre` | `"Restaurante"` | |
| `tipoLaboral` | `"w2"` o `"1099"` | |
| `pagoHora` | `"18"` | |
| `pagoDia` | `""` | pago mínimo por día |
| `frecuenciaPago` | `"semanal"` | `semanal`, `quincenal`, `mensual` |
| `diaPago` | `""` | |
| `horasExtraDespues` | `"40"` | horas tras las que se paga extra (por turno) |
| `multiplicadorExtra` | `"1.5"` | |
| `impuestoPct` | `"18"` | % estimado de impuestos |
| `descansoPagado` | `false` | |
| `limiteAlmuerzo` | `"30"` | minutos de break |
| `turnoMaxHoras` | `"8"` | cierre automático; `""` o `"0"` = nunca |
| `horarioDias` | `[false,true,true,true,true,true,false]` | domingo a sábado |
| `horarioInicio`, `horarioFin` | `"09:00"`, `"17:00"` | |
| `horarioRecordar` | `false` | recordatorios |
| `horarioUltimoRecordatorio`, `horarioUltimoRecordatorioSalida` | `""` | los usa la app |

#### Turno (`interno.turnos[]`)

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `id` | texto | `"ia_turno_2026-12-12"` | sí | único |
| `fecha` | `"AAAA-MM-DD"` | `"2026-12-12"` | sí | día local |
| `horaInicio` | fecha ISO | `"2026-12-12T14:00:00.000Z"` | sí | |
| `horaFin` | fecha ISO | `"2026-12-12T22:30:00.000Z"` | sí | |
| `breaks` | lista `{ inicio, fin }` en ISO | `[]` | sí | se restan si el descanso no se paga |
| `propinas`, `bonos` | texto | `"40"`, `""` | no | se suman al bruto |
| `notas` | texto | `""` | no | |
| `estado` | `"trabajado"` o `"pagado"` | `"trabajado"` | sí | |
| `pagoId` | texto | — | no | id del cheque que lo pagó |
| `tiempoMedio` | bool | — | no | todo a 1.5× |
| `cierreAutomatico` | bool | — | no | lo cerró la app |

La lista se guarda de más nuevo a más viejo (por `horaInicio`). Las horas ISO van en UTC: 9:00 a. m. en Miami (UTC−5 en invierno) es `T14:00:00.000Z`.

#### Turno activo (`interno.turnoActivo`)

`null` o `{ id, horaInicio, breakActivo: null o { inicio }, breaks: [], propinas, bonos, notas }`. **No lo toques**: lo maneja el reloj del teléfono.

#### Pago del trabajo (`interno.pagosTrabajo[]`)

`{ "id": "ia_cheque_1", "fecha": "2026-12-12", "montoBruto": "620", "montoNeto": "512", "bonos": "", "horasExtra": "", "descuentos": "", "metodo": "", "notas": "", "turnosIncluidos": ["ia_turno_2026-12-12"] }`.
La app, al registrarlo desde la pantalla, también pone esos turnos en `estado: "pagado"` con `pagoId`, y suma el neto al ingreso (`ingreso` si cobra mensual; si no, una entrada en `ingresosLog`).

---

## 4. Notas y alertas (`notas`, arriba del archivo)

Es la forma de avisarle algo al usuario. Salen arriba en Inicio. Cuando llegan notas nuevas por la sincronización, la app manda un aviso "Notas nuevas".

| campo | tipo | ejemplo | obligatorio | nota |
|---|---|---|---|---|
| `id` | texto | `"2026-12-13-tarjeta-azul"` | recomendado | único y fijo. Sin él, la app crea uno a partir del texto |
| `fecha` | `"AAAA-MM-DD"` o ISO | `"2026-12-13"` | sí | |
| `tipo` | `"alerta"`, `"consejo"` o `"nota"` | `"alerta"` | sí | las alertas salen primero |
| `titulo` | texto | `"Pago de Tarjeta Azul"` | uno de los dos | |
| `texto` | texto | `"Vence el 20. Mínimo $35."` | uno de los dos | texto plano; `\n` = salto de línea; no se interpreta HTML |
| `leida` | bool | `false` | sí | el usuario la marca con "Listo" |
| `oculta` | bool | — | no | el usuario la quita con "Quitar" |

- La app solo cambia `leida` y `oculta`.
- No borres ni reescribas notas viejas para "limpiar". Si quitas `oculta` de una nota, vuelve a aparecer.
- No cambies el `id` de una nota existente: para la app sería una nota nueva.
- Las notas van solo arriba del archivo, no dentro de `interno`.

---

## 5. Cómo sincroniza y mezcla la app

**Cuándo:** al abrir la app (con PIN desbloqueado), al volver a ella, al recuperar internet, cada 15 minutos con la app abierta, y unos 8 segundos después de cada cambio del usuario. Sin internet la app funciona igual y sincroniza después sin mostrar error.

**Cómo** (por la API de contenidos de GitHub, rama por defecto):

1. Baja `datos.json`.
2. Lo convierte a datos internos: toma `interno` y le aplica los cambios de las secciones legibles (solo los campos que cambiaron respecto a la última versión que este teléfono sincronizó, llamada "base").
3. Mezcla en 3 vías: base, teléfono y repositorio.
   - Lo que cambió solo en el repositorio → se toma del repositorio.
   - Lo que cambió solo en el teléfono → se queda el del teléfono.
   - **Si el mismo campo cambió en los dos lados, gana el teléfono.** Campos distintos de un mismo elemento se combinan.
   - Listas con `id` (o `account_id`) se mezclan elemento por elemento. Un elemento que un lado borró y el otro no tocó, se borra. Si el otro lado lo cambió, se queda.
   - Elementos nuevos de los dos lados se juntan (por eso las notas se suman).
4. Guarda el resultado en el teléfono y sube el archivo nuevo (regenera la cabecera y las secciones legibles).

**Casos especiales:**

- Si el archivo no existe, el teléfono lo crea.
- La primera vez que un teléfono se conecta a un archivo que ya existe, le pregunta al usuario si usar los datos del repositorio o subir los del teléfono.
- **Si el archivo no es JSON válido o le falta `interno`, el teléfono lo reemplaza con su propia copia.** Lo que escribiste se pierde (queda en el historial de commits).
- El token de GitHub nunca va en el archivo ni en el código: queda cifrado en el teléfono.
- La app también lee el formato 1 de v188 (`"datos": { ... }` en lugar de `interno`).

---

## 6. Qué puede hacer el asistente y qué no

**Puede:**
- Agregar notas y alertas.
- Marcar suscripciones como pagadas, cambiar montos y días de cobro, agregar suscripciones nuevas.
- Actualizar lo que se debe en tarjetas y préstamos, pagos mínimos, cuotas y fechas.
- Actualizar saldos de cuentas y el ahorro aparte.
- Agregar movimientos, turnos y pagos del trabajo en `interno`, ajustando saldos como se explica arriba.
- Agregar cuentas, tarjetas o préstamos nuevos con un `id` nuevo.

**No debe:**
- Guardar tokens, contraseñas, PIN, números completos de tarjeta o de cuenta, ni números de ruta. `mask` solo lleva los últimos 4 dígitos.
- Cambiar `id` o `account_id` existentes, ni reutilizar el `id` de algo borrado.
- Tocar `turnoActivo`, la configuración del perfil o los datos de versiones viejas (`cards`, `debito`, `cash`, `bankTransactions`, `gastosFijosReconocidos`).
- Registrar a mano una cuota de un préstamo con `automatico: true` (la app ya la cobra sola; quedaría doble).
- Borrar notas, movimientos o turnos que el usuario hizo, salvo que el usuario lo pida.
- Reescribir el archivo entero desde cero o cambiar `formato`.
- Escribir en el repositorio del código de la app (`Cuentas`). Los datos de dinero solo van en el repositorio privado.

---

## 7. Reglas para escribir sin romper nada

1. **Lee la versión más nueva justo antes de escribir** (con su `sha`) y haz **un solo commit** por actualización. Si GitHub responde conflicto (409/422 por `sha` viejo), vuelve a leer y aplica tus cambios otra vez.
2. **Cambia solo lo necesario.** Deja todo lo demás exactamente igual, incluidos campos que no entiendas.
3. **Si cambias en `interno` algo que también sale en una sección legible, cambia los dos al mismo valor.** Ejemplo: el saldo de un préstamo está en `interno.loans[].saldoTotal` y en `deudas[].balance`. Si solo cambias `interno`, un teléfono que se conecte por primera vez tomaría el valor viejo de la sección legible.
4. **Para borrar algo, quítalo de `interno` y de la sección legible.** Quitarlo solo de la sección legible no lo borra.
5. Usa `id` nuevos y únicos para lo que crees, por ejemplo `"ia_2026-12-13_gimnasio"`.
6. Pon `"actualizadoPor": "asistente"` y la hora actual en `"actualizado"`.
7. Fechas: `"AAAA-MM-DD"`; meses: `"AAAA-MM"`; horas: ISO en UTC.
8. Revisa que el JSON sea válido antes de subirlo.
9. Si el usuario cambia lo mismo en el teléfono a la vez, gana el teléfono. Para avisar algo importante, deja además una nota.

---

## 8. Ejemplos (montos e ids inventados)

En cada ejemplo, "antes" y "después" muestran solo la parte que cambia.

### 8.1 Dejar una alerta

Agregar al final de `notas`:

```json
{ "id": "2026-12-13-luz", "fecha": "2026-12-13", "tipo": "alerta", "titulo": "La luz vence mañana", "texto": "Monto estimado: $96.\nMárcala como pagada cuando la pagues.", "leida": false }
```

### 8.2 Marcar una suscripción como pagada este mes

En `suscripciones`: `"pagado": false` → `"pagado": true`. No resta dinero de ninguna cuenta. Si el pago salió del débito, agrega también el movimiento (8.8).

### 8.3 Agregar una suscripción nueva

Opción simple, en `suscripciones` (queda con categoría "otro"):

```json
{ "id": "ia_sub_musicplus", "nombre": "MusicPlus", "monto": 11.99, "diaCobro": 5, "pagado": false }
```

Opción completa, en `interno.subs` y también en `suscripciones` con los mismos datos:

```json
{ "id": "ia_sub_gimnasio", "nombre": "Gimnasio", "monto": "29.99", "categoria": "gym", "icono": "dumbbell", "diaPago": "5", "pagadoMes": "" }
```

```json
{ "id": "ia_sub_gimnasio", "nombre": "Gimnasio", "monto": 29.99, "diaCobro": 5, "fechaCobro": "2026-12-05", "pagado": false }
```

### 8.4 Actualizar lo que se debe en una tarjeta

En `deudas`: `{ "id": "id_1765600000000_2", "tipo": "tarjeta", "balance": 820.5, ... }` → `"balance": 640`. Si también cambias `interno`, pon `balance_current: 640` en esa cuenta.

### 8.5 Agregar una tarjeta nueva

En `interno.cuentasLocales`:

```json
{ "account_id": "ia_card_verde", "name": "Tarjeta Verde", "mask": "0042", "type": "credit", "subtype": "credit card", "balance_current": 150, "balance_available": null, "balance_limit": 1000, "liab_apr": 22.9, "liab_pago_minimo": 25, "liab_fecha_limite": "2026-12-22", "dia_pago": 22, "color": "#0E7C66" }
```

Y en `deudas`:

```json
{ "id": "ia_card_verde", "tipo": "tarjeta", "nombre": "Tarjeta Verde", "balance": 150, "pagoMinimo": 25, "fechaVencimiento": "2026-12-22" }
```

### 8.6 Registrar un pago a un préstamo (sin pago automático)

Préstamo con `saldoTotal: "4200"`, tasa 7.5 %, mensual, pago de 180. Interés = 4200 × 7.5 / 100 / 12 = 26.25; principal = 153.75; saldo nuevo = 4046.25.

En `interno.loans[]` de ese préstamo:

```json
"saldoTotal": "4046.25",
"ultimoPago": "2026-12-15",
"pagosRealizados": [ { "id": "ia_pago_moto_2026-12", "fecha": "2026-12-15", "monto": 180, "interes": 26.25, "principal": 153.75, "saldo": 4046.25 }, "...los pagos anteriores..." ]
```

En `deudas`: `"balance": 4046.25`. Si el dinero salió del débito, agrega también el movimiento del gasto (8.8).

### 8.7 Agregar un préstamo nuevo

En `interno.loans`:

```json
{ "id": "ia_loan_laptop", "nombre": "Laptop", "saldoTotal": "900", "montoOriginal": "1200", "montoPago": "100", "tasa": "0", "frecuencia": "mensual", "ultimoPago": "2026-12-01", "automatico": false, "fuenteAutomatica": "debito", "pagosRealizados": [] }
```

Y en `deudas`:

```json
{ "id": "ia_loan_laptop", "tipo": "prestamo", "nombre": "Laptop", "balance": 900, "pagoMinimo": 100 }
```

### 8.8 Agregar un gasto que sale del débito

Cuenta de débito `id_1765600000000_6` con saldo 1500. En `interno.movimientos`:

```json
{ "id": "ia_2026-12-13_super", "fecha": "2026-12-13", "descripcion": "Supermercado", "merchant_name": "Supermercado", "monto": -54.3, "categoria": "supermercado", "account_id": "id_1765600000000_6", "account_name": "Débito", "account_mask": "1234", "pendiente": false, "ajustaSaldo": true, "tarjeta_id": null, "ajustaTarjeta": false, "manual": true }
```

Y en esa cuenta de `interno.cuentasLocales`: `"balance_current": 1445.7`, `"balance_available": 1445.7`.

Si el gasto coincide con un pago fijo de este mes, la app lo marcará pagado sola al abrir.

### 8.9 Agregar un ingreso

Igual que 8.8 con `monto` positivo y categoría de ingreso:

```json
{ "id": "ia_2026-12-12_cheque", "fecha": "2026-12-12", "descripcion": "Cheque", "merchant_name": "Cheque", "monto": 512, "categoria": "salario", "account_id": "id_1765600000000_6", "account_name": "Débito", "account_mask": "1234", "pendiente": false, "ajustaSaldo": true, "tarjeta_id": null, "ajustaTarjeta": false, "manual": true }
```

Y sube el saldo de la cuenta 512 (en `balance_current` y `balance_available`).

### 8.10 Registrar un pago a una tarjeta

Desde débito (saldo 1500) a la tarjeta `ia_card_verde` (debe 150), pago de 100. En `interno.movimientos`:

```json
{ "id": "ia_2026-12-14_pago_verde", "fecha": "2026-12-14", "descripcion": "Pago a Tarjeta Verde", "merchant_name": "Pago a Tarjeta Verde", "monto": -100, "categoria": "tarjeta_credito", "account_id": "id_1765600000000_6", "account_name": "Débito", "account_mask": "1234", "pendiente": false, "ajustaSaldo": true, "tarjeta_id": "ia_card_verde", "ajustaTarjeta": true, "manual": true }
```

Cambios de saldo: débito 1500 → 1400 (los dos campos); tarjeta `balance_current` 150 → 50; en `deudas` de esa tarjeta, `"balance": 50`.

### 8.11 Actualizar el saldo de una cuenta de ahorro o el ahorro aparte

En `ahorros.cuentas`: `{ "id": "id_1765600000000_4", "nombre": "Ahorro", "saldo": 1200 }` → `"saldo": 1350`.
Efectivo aparte: `"ahorroAparte": 300` → `"ahorroAparte": 350`.
Si también cambias `interno`, pon el mismo valor en `balance_current` y `balance_available` de la cuenta, y en `interno.ahorroActual`.

### 8.12 Agregar una cuenta de ahorro nueva

Solo en `interno.cuentasLocales` (y, si quieres, en `ahorros.cuentas` con el mismo id y saldo):

```json
{ "account_id": "ia_ahorro_viaje", "name": "Ahorro viaje", "mask": "", "type": "depository", "subtype": "savings", "balance_current": 400, "balance_available": 400, "balance_limit": null, "liab_apr": null, "liab_pago_minimo": null, "liab_fecha_limite": null, "dia_pago": null }
```

Para una cuenta de débito, lo mismo con `"subtype": "checking"`.

### 8.13 Cambiar el color de una cuenta o tarjeta

En `interno.cuentasLocales` de esa cuenta: `"color": "#5B3A9E"`. Para volver al color de siempre, quita el campo `color`.

### 8.14 Agregar un turno trabajado

En `interno.turnos` (no en la sección `turnos`):

```json
{ "id": "ia_turno_2026-12-11", "fecha": "2026-12-11", "horaInicio": "2026-12-11T14:00:00.000Z", "horaFin": "2026-12-11T22:00:00.000Z", "breaks": [ { "inicio": "2026-12-11T18:00:00.000Z", "fin": "2026-12-11T18:30:00.000Z" } ], "propinas": "35", "bonos": "", "notas": "", "estado": "trabajado" }
```

Ponlo en su lugar para que la lista quede de más nuevo a más viejo.

### 8.15 Registrar un cheque del trabajo

En `interno.pagosTrabajo`:

```json
{ "id": "ia_cheque_2026-12-12", "fecha": "2026-12-12", "montoBruto": "620", "montoNeto": "512", "bonos": "", "horasExtra": "", "descuentos": "", "metodo": "", "notas": "", "turnosIncluidos": ["ia_turno_2026-12-11"] }
```

En cada turno incluido: `"estado": "pagado"`, `"pagoId": "ia_cheque_2026-12-12"`. Si el dinero ya está en el débito, registra también el ingreso (8.9) **o** súmalo a `ingresosLog` (`{ "id": "ia_ing_1", "monto": "512", "month": "2026-12" }`), no las dos cosas.

### 8.16 Borrar algo

Ejemplo: quitar la suscripción `ia_sub_musicplus`. Quítala de `interno.subs` **y** de `suscripciones`. Para un préstamo o tarjeta: de `interno.loans` o `interno.cuentasLocales` **y** de `deudas`. Solo borra lo que el usuario pidió.

---

## 9. Lista de control antes de cada commit

- [ ] Leí el `datos.json` más nuevo y uso su `sha`.
- [ ] El JSON es válido y conserva `app`, `tipo`, `formato: 2` e `interno`.
- [ ] Solo cambié lo necesario; lo demás está igual.
- [ ] Lo que cambié en `interno` y también sale en una sección legible tiene el mismo valor en los dos lados.
- [ ] Los movimientos con `ajustaSaldo` o `ajustaTarjeta` en `true` tienen el saldo ya ajustado.
- [ ] Ningún `id` existente cambió; los nuevos son únicos.
- [ ] No hay tokens, contraseñas ni números completos de cuenta o tarjeta.
- [ ] Puse `"actualizadoPor": "asistente"` y la hora en `"actualizado"`.
- [ ] Si hay algo que el usuario deba saber, dejé una nota.
