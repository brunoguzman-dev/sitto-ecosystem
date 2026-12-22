# Guía para Dueños y Administradores de MiPyME

Esta guía resume cómo poner en marcha **Sitto ERP** con el modo **Core MiPyME**, sin abrumar a tu equipo con pantallas que todavía no necesitás.

## 1. Elegí tu vista: Core MiPyME vs. Avanzado (16 módulos)

En la barra superior de Sitto ERP podés alternar entre dos modos de navegación según el tamaño de tu operación:

| Modo | Módulos visibles | Recomendado para |
| :--- | :--- | :--- |
| **Core MiPyME** | Gestión (`01`), Finanzas (`02`), Ventas (`05`), Compras (`06`), Socios (`07`), Bancos (`08`), Inventario (`09`) | Emprendedores, comercios y PyMEs en etapa de ordenamiento |
| **Avanzado (16)** | Los 16 módulos completos (incluye MRP, Producción, Proyectos, RRHH, Activos y BI) | Empresas medianas con múltiples sucursales o planta operativa |

El cambio **no borra ni desactiva datos**: solo simplifica el menú lateral para que el trabajo diario sea más rápido.

## 2. Configuración inicial recomendada

1. Verificá **Razón Social, RUC con DV Módulo 11 y dirección fiscal** en `/erp/admin/init/company-details`.
2. Cargá tus **timbrados vigentes y puntos de expedición** (`001-001`) en `/erp/admin/init/document-numbering`.
3. Configurá tus **cuentas contables y moneda funcional (`PYG` / `USD`)** en `/erp/finance/chart-of-accounts`.
4. Invitá a tu equipo con el rol mínimo necesario:
   - `OWNER_ADMIN` para dirección y configuración general.
   - `SALES_LEAD` o `SALES_REP` para pipeline comercial en [Sitto CRM](/crm).
   - `CASHIER_POS` para operación de mostrador en [Caja PDV](/erp/pos).
   - `EXTERNAL_ACCOUNTANT` para acceso exclusivo al [Portal Contador RG 90](/erp/accounting/tax-close).

## 3. Ciclo comercial de punta a punta

El flujo estándar mantiene trazabilidad automática en stock, caja y contabilidad:

```text
Presupuesto -> Pedido -> Entrega / Stock -> Factura (SIFEN) -> Cobro -> Asiento contable
```

- Desde **Sitto CRM**, una oportunidad ganada se convierte en presupuesto dentro de `/erp/sales/quotations` conservando la referencia de origen (`source_opportunity_id`).
- Cada factura emitida se valida en modo **OFFLINE_VALIDATED** con aritmética exacta (`ErpDecimal`) y alimenta el Libro IVA RG 90 del período.

## 4. Control mensual sin sorpresas

> Antes de enviar información a tu estudio contable, revisá el **Checklist Pre-Marangatu** en `/erp/accounting/tax-close`. Confirmá que no haya RUCs con dígito verificador inválido, timbrados vencidos ni compras pendientes de imputación.

## 5. Buenas prácticas de seguridad

- Usá cuentas individuales por colaborador: nunca compartas la contraseña de administrador.
- Revisá periódicamente los reportes de conciliación bancaria CSV en `/erp/banking`.
- Recordá que las pruebas SIFEN locales corren en `OFFLINE_VALIDATED` y **no transmiten documentos a DNIT**.
