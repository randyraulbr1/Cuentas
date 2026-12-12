# Formato de datos de 305 Save

Todo vive en el dispositivo: IndexedDB `cuentas-claras-db`, almacén `kv`, clave `cuentas-claras:datos-v3:<idPerfil>`. El respaldo de Opciones → Datos es el mismo objeto envuelto así:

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
