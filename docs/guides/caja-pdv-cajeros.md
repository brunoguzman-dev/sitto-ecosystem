# Guía Operativa de Caja PDV para Cajeros (`/erp/pos`)

La pantalla de **Punto de Venta (`/erp/pos`)** está diseñada sin barra lateral para cobrar rápido en mostrador o tablet, con botones táctiles amplios y cálculo exacto de **IVA incluido** (`10%`, `5%` y `0%`).

## 1. Inicio de turno

1. Ingresá a [Caja PDV](/erp/pos) desde el menú rápido de **Sitto ERP**.
2. Verificá el **fondo fijo de apertura** en Guaraníes (`PYG`) y confirmá que el turno esté abierto.
3. Conectá o probá el lector de código de barras (o buscá por nombre/SKU desde el buscador superior).

## 2. Atajos de teclado en mostrador

| Atajo | Acción |
| :--- | :--- |
| `F2` | Abrir modal de **Cobro mixto** |
| `F4` | Registrar **Sangría** (retiro) o **Ingreso** de efectivo en caja |
| `F6` | Cargar **Recepción de mercaderías** rápida |
| `F7` | Abrir historial de **Reimpresiones** (10 por página o por número) |
| `F8` | Ejecutar **Corte Z** (cierre definitivo de turno) |
| `F10` | Cambiar de **Operador / Cajero** mediante PIN |

## 3. Cómo registrar cobros mixtos

En Paraguay es habitual combinar medios de pago en una misma venta. El modal `F2` permite acumular:

- **Efectivo:** ingresá el monto recibido para ver el vuelto exacto en formato tabular.
- **Transferencia SIPAP / QR:** registrá el importe confirmado en tu cuenta o posnet QR.
- **Tarjeta Débito / Crédito:** verificá la aprobación antes de confirmar.
- **Cheque:** completá el monto y los datos de respaldo.

> El botón **Confirmar cobro e imprimir ticket** se habilita únicamente cuando el saldo restante llega exactamente a `Gs. 0`.

## 4. Corte X vs. Corte Z

- **Corte X (parcial):** consulta el arqueo parcial del turno sin cerrar la caja. Útil en cambios de guardia o controles intermedios.
- **Corte Z (cierre):** consolida ventas por medio de pago, IVA, sangrías y diferencia de efectivo para cerrar el turno definitivamente.

## 5. Ticket térmico 80mm, contingencia offline y sincronización

- El comprobante térmico se formatea en **42 columnas** con CDC agrupado de 4 en 4 y URL de consulta `ekuatia.set.gov.py/consultas`.
- Mientras el entorno opere en `OFFLINE_VALIDATED`, el ticket indica explícitamente **MODO OFFLINE VALIDADO — SIN TRANSMISION DNIT**.
- **Cola offline ante cortes de red:** si se cae internet al confirmar una venta, el PDV resguarda la operación localmente con una `Idempotency-Key` única, imprime un ticket de contingencia (`PENDIENTE DE SINCRONIZACION`) y libera la caja para seguir cobrando.
- Al recuperarse la conexión (o al presionar **Sincronizar cola (N)** en la barra superior), el terminal envía las ventas pendientes sin duplicar facturas gracias a la idempotencia transaccional.
