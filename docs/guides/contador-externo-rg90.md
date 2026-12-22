# Guía para Contadores Externos (`EXTERNAL_ACCOUNTANT`)

El rol **Contador Externo** permite acceder a la contabilidad, conciliación bancaria, monitor SIFEN y exportación RG 90 de una o varias empresas sin exponer operaciones comerciales ni configuración sensible.

## 1. Matriz de permisos del rol

| Capacidad | Permitido |
| :--- | :--- |
| Leer asientos y libros contables (`erp:accounting:read`) | Sí |
| Ejecutar cierre fiscal mensual (`erp:accounting:close`) | Sí |
| Exportar Libro IVA RG 90 / Marangatu (`erp:rg90:export`) | Sí |
| Monitorear CDC, XML y KuDE SIFEN (`erp:sifen:monitor`) | Sí |
| Conciliar extractos bancarios CSV (`erp:bank:reconcile`) | Sí |
| Operar Caja PDV (`erp:pos:operate`) | No |
| Escribir en CRM (`crm:pipeline:write`) | No |
| Modificar empresa, roles o timbrados (`erp:settings:manage`) | No |

## 2. Rutina mensual en el Portal Contador

Ingresá a [Portal Contador RG 90](/erp/accounting/tax-close) y seguí este orden:

1. Seleccioná el **período fiscal** (`YYYY-MM`).
2. Pulsá **Sincronizar Libro RG 90** si se emitieron facturas o compras recientes.
3. Revisá el **Checklist Pre-Marangatu**:
   - **RUCs validados (Módulo 11):** todos los comprobantes deben tener RUC o CI válido.
   - **Timbrados vigentes:** verificá que no existan timbrados vencidos al cierre del período.
   - **Cuadre contable (Partida Doble):** `SUM(Debe) === SUM(Haber)` con diferencia exacta `0`.
   - **Compras sin imputar:** revisá facturas pendientes de asiento antes de declarar Form. 120.
4. Verificá la tabla **Resumen Libro IVA RG 90** (Exento, Gravado 5%, IVA 5%, Gravado 10%, IVA 10% y posición neta a pagar o saldo a favor).
5. Descargá **Ventas CSV** y **Compras CSV**.

## 3. Formato CSV compatible con Marangatu

El archivo exportado usa codificación UTF-8 con BOM y separador `;` con columnas estándar RG 90:

```text
TIPO_REGISTRO;TIPO_ID;RUC_O_DOC;RAZON_SOCIAL;TIPO_COMPROBANTE;FECHA_EMISION;TIMBRADO;NUMERO_COMPROBANTE;GRAVADO_10;IVA_10;GRAVADO_5;IVA_5;EXENTO;TOTAL;CONDICION;CDC
```

> Todos los campos de texto se sanitizan automáticamente contra inyección de fórmulas (`=`, `+`, `-`, `@`) antes de descargar.

## 4. Validación SIFEN v150 (modo `OFFLINE_VALIDATED`)

- Los documentos electrónicos se generan con `ErpDecimal` (`0` decimales en `PYG`, `2` en `USD`), soportan `iAfecIVA` `1..4` (incluyendo **gravado parcial** con `dPropIVA`), pagos mixtos `<gPaConEIni>`, cuotas `<gCuotas>` y `<gCamDEAsoc>` obligatorio en `NCE`/`NDE`.
- **Importante:** el entorno actual no realiza transmisiones salientes a DNIT; todas las validaciones XML, firma XMLDSig y QR se verifican localmente.
