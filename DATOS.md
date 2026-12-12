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

## Archivo sincronizado (Opciones → Sincronizar con GitHub)

La app guarda todo el perfil en un archivo (por defecto `datos.json`) en la raíz del repositorio privado que el usuario elija. El archivo es el mismo sobre que el respaldo:

```json
{ "app": "305 Save", "tipo": "datos", "formato": 1, "version": "v188", "actualizado": "2026-12-13T12:00:00Z", "actualizadoPor": "app", "datos": { ... } }
```

Cuándo sincroniza: al abrir la app, al volver a ella, cada 15 minutos mientras está abierta y unos segundos después de cada cambio.

Cómo decide:
- Si solo cambió el archivo del repositorio, la app usa esos datos.
- Si solo cambió el teléfono, sube sus datos.
- Si cambiaron los dos a la vez, gana el teléfono; las notas de los dos lados se unen. La versión anterior del archivo queda en el historial de GitHub.

Para otro asistente que actualice el archivo cada día:
1. Lee siempre la última versión del archivo justo antes de escribir y escribe un solo commit.
2. Cambia solo lo que necesites dentro de `datos` y deja el resto igual. Pon `actualizadoPor: "asistente"` y la fecha en `actualizado`.
3. Respeta la regla de saldos de la sección Movimientos.
4. Para avisar al usuario, agrega una nota en `datos.notas`.
5. No guardes tokens, contraseñas ni números de cuenta en el archivo.

El token de GitHub nunca va en el archivo ni en el código: se escribe en la app y se guarda solo en ese teléfono.
