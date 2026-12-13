# Formato de datos de 305 Save

Todo vive en el dispositivo y, si el usuario lo conecta, también en un solo archivo JSON de un repositorio privado de GitHub (ver "Archivo sincronizado" abajo). Localmente: IndexedDB `cuentas-claras-db`, almacén `kv`, clave `cuentas-claras:datos-v3:<idPerfil>`. El respaldo de Opciones → Datos es el mismo objeto envuelto así:

```json
{ "app": "305 Save", "tipo": "respaldo", "formato": 1, "version": "v184", "fecha": "2026-12-12T23:00:00Z", "perfil": "Mi cuenta", "datos": { ... } }
```

Restaurar un respaldo reemplaza todos los datos del perfil activo.

## Cuentas (`datos.cuentasLocales`)

| campo | tipo | nota |
|---|---|---|
| `account_id` | texto | único |
| `name` | texto | nombre visible |
| `mask` | texto | últimos dígitos, opcional |
| `type` | `"depository"` o `"credit"` | |
| `subtype` | `"checking"`, `"savings"` o `"credit card"` | débito, ahorro, tarjeta |
| `balance_current` | número | saldo; en tarjetas es lo que se debe (positivo) |
| `balance_available` | número o null | débito/ahorro: se usa primero si existe |
| `balance_limit` | número o null | límite de la tarjeta |
| `liab_apr`, `liab_pago_minimo` | número o null | APR y pago mínimo |
| `liab_fecha_limite` | `"AAAA-MM-DD"` o null | próximo pago |
| `dia_pago` | número 1–31 o null | día de pago de la tarjeta |
| `color` | `"#RRGGBB"`, opcional | color de la tarjeta o cuenta; sin él se usa el color de siempre (v191) |

## Movimientos (`datos.movimientos`)

| campo | tipo | nota |
|---|---|---|
| `id` | texto | único |
| `fecha` | `"AAAA-MM-DD"` | |
| `descripcion`, `merchant_name` | texto | |
| `monto` | número | negativo = gasto, positivo = ingreso |
| `categoria` | texto | p. ej. `supermercado`, `restaurantes`, `streaming`, `ingreso`, `tarjeta_credito`, `otros` |
| `account_id` | texto o null | cuenta de donde sale o entra |
| `ajustaSaldo` | bool | si ya se aplicó al saldo de esa cuenta |
| `tarjeta_id` | texto o null | solo en pagos de tarjeta |
| `ajustaTarjeta` | bool | si ya se restó de la deuda de esa tarjeta |
| `manual` / `importado` | bool | origen: escrito a mano o CSV/banco viejo |

Regla importante: los saldos se guardan ya ajustados. Quien agregue un movimiento con `ajustaSaldo: true` también tiene que cambiar `balance_current` de la cuenta (y de la tarjeta si `ajustaTarjeta: true`), o poner esos campos en `false` para que el saldo no cambie. La app lo hace sola cuando el movimiento se agrega desde la pantalla.

## Pagos fijos (`datos.subs`)

`{ id, nombre, monto (texto), categoria, icono, pagadoMes ("AAAA-MM" del último mes pagado o "") }`

## Notas y alertas (`datos.notas`)

Lista que la app muestra arriba en Inicio. Sirve para que otro asistente deje avisos.

`{ id, fecha ("AAAA-MM-DD" o fecha ISO), tipo ("alerta" | "consejo" | "nota"), titulo, texto, leida (bool), oculta (bool, opcional) }`

- `id` tiene que ser único y no cambiar (por ejemplo `"2026-12-13-discover"`).
- La app solo cambia `leida` (cuando el usuario toca "Listo") y `oculta` (cuando toca "Quitar"). No borres notas que el usuario ya ocultó: si vuelven sin `oculta` aparecerán otra vez.
- El texto se muestra como texto plano; los saltos de línea `\n` se respetan. No se interpreta HTML.
- Las alertas salen primero.

## Archivo sincronizado `datos.json` (Opciones → Sincronizar con GitHub)

La app guarda una copia en `datos.json`, en la raíz de un repositorio **privado** del usuario (por defecto `305-datos`). La app se niega a usar un repositorio público. Los datos de dinero nunca van al repositorio del código de la app.

```json
{
  "app": "305 Save", "tipo": "datos", "formato": 2, "version": "v189",
  "actualizado": "2026-12-13T12:00:00Z", "actualizadoPor": "app",
  "suscripciones": [ { "id": "...", "nombre": "Netflix", "monto": 15.49, "diaCobro": 12, "fechaCobro": "2026-12-12", "pagado": false } ],
  "deudas": [
    { "id": "...", "tipo": "tarjeta", "nombre": "Discover", "balance": 820.5, "pagoMinimo": 35, "fechaVencimiento": "2026-12-20" },
    { "id": "...", "tipo": "prestamo", "nombre": "Carro", "balance": 9400, "pagoMinimo": 310, "fechaVencimiento": "2026-12-28" }
  ],
  "ahorros": { "total": 1500, "cuentas": [ { "id": "...", "nombre": "Ahorro", "saldo": 1200 } ], "ahorroAparte": 300, "meta": 5000 },
  "pagosDelMes": { "mes": "2026-12", "lista": [ ... ], "totalPagado": 0, "totalPendiente": 15.49 },
  "turnos": [ { "id": "...", "fecha": "2026-12-12", "inicio": "...", "fin": "...", "horas": 8, "propinas": 40, "notas": "" } ],
  "turnoActivo": null,
  "notas": [ { "id": "2026-12-13-discover", "fecha": "2026-12-13", "tipo": "alerta", "titulo": "...", "texto": "...", "leida": false } ],
  "interno": { ... }
}
```

- Las secciones `suscripciones`, `deudas`, `ahorros`, `turnos` y `notas` son las que el asistente lee y cambia.
- `pagosDelMes`, `fechaCobro`, `ahorros.total` y la `fechaVencimiento` de los préstamos se calculan solos: cambiarlos no hace nada.
- `interno` es la copia completa de la app (lo de las secciones de arriba de este documento). Se puede leer; si se cambia, hay que dejar las secciones de arriba igual que estaban.
- Campos que la app toma de las secciones: suscripción `nombre`, `monto`, `diaCobro`, `pagado`; tarjeta `nombre`, `balance`, `pagoMinimo`, `fechaVencimiento`; préstamo `nombre`, `balance`, `pagoMinimo`; cuenta de ahorro `nombre`, `saldo`; `ahorroAparte` y `meta`. Un elemento nuevo sin `id` se crea con uno nuevo.
- `notas`: si una nota no trae `id`, la app le pone uno. La app solo cambia `leida` y `oculta`.

Cuándo sincroniza: al abrir la app, al volver a ella, al recuperar internet, cada 15 minutos mientras está abierta y unos segundos después de cada cambio. Sin internet la app funciona igual y sincroniza después, sin avisos de error.

Cómo mezcla (compara con la última versión sincronizada):
- Lo que cambió solo en el repositorio se toma del repositorio.
- Lo que cambió solo en el teléfono se queda como en el teléfono.
- Si el mismo campo cambió en los dos lados, gana el teléfono. Campos distintos del mismo elemento se combinan.
- Un elemento que un lado borró y el otro no tocó se borra; si el otro lado lo cambió, se queda.
- Lo que marcó el usuario (pagado, leida, oculta) no se pierde. La versión anterior queda en el historial de GitHub.

Para el asistente que actualiza el archivo cada día:
1. Lee la última versión justo antes de escribir y haz un solo commit.
2. Cambia solo lo necesario. Pon `actualizadoPor: "asistente"` y la fecha en `actualizado`.
3. Para avisar al usuario, agrega una nota en `notas`.
4. No guardes tokens, contraseñas ni números de cuenta en el archivo.

El token de GitHub nunca va en el archivo ni en el código. Se escribe una vez en la app y queda cifrado en el teléfono; la app solo lo usa desbloqueada con el PIN. Debe ser un token fine-grained con acceso solo al repositorio de datos y permiso Contents: Read and write.

La app también lee el formato 1 (`"datos": { ... }`) de v188.
