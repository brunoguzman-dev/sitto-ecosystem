# Guía de Inventario Paso a Paso para MiPyMEs

El **Módulo de Inventario (`/erp/inventory`)** de **Sitto ERP** está pensado para emprendedores, comercios y distribuidoras que necesitan saber exactamente qué hay en cada depósito, cuánto cuesta y cuándo reponer mercadería, sin planillas complicadas ni tecnicismos logísticos.

---

## 1. Cómo funciona tu inventario: nada desaparece sin rastro

En lugar de sumar o restar números sueltos que después nadie sabe explicar, Sitto usa un modelo de **doble entrada**. Cada unidad que entra, se mueve o sale siempre tiene un **Origen** y un **Destino**:

```text
  [ Proveedores ] ──( Recibir Mercancía )──> [ Depósito Central ]
                                                     │
                ┌────────────────────────────────────┼────────────────────────────────────┐
                ▼                                    ▼                                    ▼
      ( Venta / Entrega )                    ( Transferir )                     ( Ajuste / Pérdida )
                │                                    │                                    │
                ▼                                    ▼                                    ▼
          [ Clientes ]                      [ Depósito Sucursal ]               [ Registro de Mermas ]
```

Gracias a este flujo:
- Si recibís 20 cajas, el sistema anota `Proveedores -> Tu Depósito (+20)`.
- Si movés 5 cajas a otra sucursal, anota `Depósito Central -> Sucursal (5)` sin alterar tu stock total de la empresa.
- Si se rompe 1 unidad, registrás **Ajuste / Pérdida** y queda documentado `Tu Depósito -> Registro de Mermas (-1)` con su motivo y respaldo contable.

### Semáforo visual de existencias

En el **Catálogo Visual**, cada producto muestra un indicador de color automático según su stock mínimo configurado:

| Color | Significado | Qué hacer |
| :--- | :--- | :--- |
| **Verde (`Disponible`)** | Stock por encima del mínimo y margen de seguridad. | Operación normal; podés vender o transferir sin alertas. |
| **Amarillo (`Por reponer`)** | Stock cercano al mínimo o al punto de reposición. | Planificá tu próximo pedido a proveedor antes de quedarte sin mercadería. |
| **Rojo (`Crítico / Sin stock`)** | Stock en cero o por debajo del mínimo configurado. | Priorizá **Recibir Mercancía** o avisá en mostrador. |

---

## 2. Tutorial 1: Cómo dar de alta un producto paso a paso

Entrá a **Inventario → Alta y Productos** (`/erp/inventory/items`) y seguí este recorrido:

```text
  1. Código SKU y Nombre  ──>  2. Categoría y Código de Barras  ──>  3. Costo, Precio y Stock Mínimo  ──>  4. Foto del Producto
```

| Campo | Para qué sirve | Ejemplo práctico |
| :--- | :--- | :--- |
| **Código SKU** | Identificador corto e irrepetible dentro de tu empresa. | `CAFE-500` |
| **Nombre del producto** | Descripción clara para mostrador, ventas y reportes. | `Café Molido Premium 500g` |
| **Categoría** | Agrupa productos similares para filtrar rápido el catálogo. | `Alimentos y Bebidas` |
| **Código de barras** | Permite escanear con lector USB o cámara en Caja PDV e Inventario. | `7840012345678` |
| **Costo unitario (Gs.)** | Referencia del costo de compra para calcular márgenes y valorización. | `25.000` |
| **Precio venta (Gs.)** | Precio base que toma automáticamente el Punto de Venta (PDV). | `45.000` |
| **Stock mínimo** | Umbral que activa las alertas amarilla y roja del semáforo. | `10` |
| **Control (Lote / Serie)** | Elegí **Con Lote** si vence (alimentos/farmacia) o **Por Serie** si tiene serial único (equipos/celulares). | `Con Lote y Vencimiento` |
| **Foto del producto** | Imagen liviana optimizada automáticamente para reconocerlo al instante en el catálogo y PDV. | Foto nítida del envase |

---

## 3. Tutorial 2: Recibir mercancía y transferir entre depósitos

### Recibir Mercancía (cuando llega un proveedor)

1. Desde **Resumen y Catálogo** (`/erp/inventory`), presioná **Recibir Mercancía** (o el botón rápido de entrada en la tarjeta del producto).
2. Si tenés lector, escaneá el código de barras en el campo superior para seleccionar el producto automáticamente.
3. Elegí el **Depósito de ingreso**, escribí la **Cantidad** recibida y verificá el **Costo unitario (Gs.)**.
4. Si el producto usa lotes o series, cargá el número de lote y vencimiento (o los números de serie separados por coma).
5. Presioná **Revisar y confirmar**, controlá el resumen `Proveedores -> Tu Depósito` y confirmá el registro.

### Transferir entre Depósitos (mover stock de un local a otro)

1. Hacé clic en **Transferir**.
2. Seleccioná **Depósito de origen** y **Depósito de destino** (deben ser distintos).
3. Indicá la **Cantidad** a trasladar; el sistema valida que exista stock disponible antes de continuar.
4. Confirmá la operación: queda trazado `Depósito Origen -> Depósito Destino` sin duplicar costos ni crear ventas ficticias.

> Si trasladás mercadería por ruta o calle entre dos locales distintos en Paraguay, respaldá el viaje emitiendo una **Nota de Remisión** desde **Inventario → Notas de Remisión** (`/erp/inventory/remisiones`).

---

## 4. Tutorial 3: Cómo hacer un conteo cíclico sin cerrar tu negocio

Un **conteo cíclico** consiste en contar un grupo pequeño de productos por semana (por ejemplo, una categoría o un estante) mientras tu local sigue atendiendo normalmente:

```text
  [ 1. Elegir depósito y producto ]
                 │
                 ▼
  [ 2. Contar unidades físicas reales ]
                 │
                 ▼
  [ 3. Cargar cantidad en Conteo Cíclico ] ──> ( Sistema calcula diferencia automática )
                 │
                 ▼
  [ 4. Aplicar diferencia al stock ] ──> ( Ajusta existencia y contabilidad )
```

### Pasos dentro de Sitto ERP

1. Ingresá a **Inventario → Conteo Cíclico** (`/erp/inventory/countings`).
2. Seleccioná el **Producto**, el **Depósito** y escribí exactamente la cantidad física que contaste en estante.
3. Si querés evitar que alguien mueva ese producto durante el conteo, marcá la casilla de bloqueo temporal (*Freeze*).
4. Hacé clic en **Crear Conteo**. El sistema compara lo contado contra lo registrado en libros.
5. Cuando revises el conteo en estado abierto, presioná **Aplicar diferencia al stock**:
   - Si **sobraron** unidades, ingresa la diferencia desde `Ajustes y Mermas -> Tu Depósito`.
   - Si **faltaron** unidades, descarga la diferencia desde `Tu Depósito -> Ajustes y Mermas` y genera el asiento contable automático.

---

## 5. Tutorial 4: Procesar salidas, entregas y ajustes por pérdida

No toda salida de mercadería es igual. En **Sitto ERP** cada caso tiene su camino correcto:

| Situación | Dónde hacerlo | Qué ocurre en el sistema |
| :--- | :--- | :--- |
| **Venta directa en mostrador** | [Caja PDV](/erp/pos) | Cobra, emite ticket/comprobante y descuenta stock hacia `Clientes` automáticamente. |
| **Venta con factura a crédito o pedido** | [Ventas](/erp/sales) | Reserva en Pedido, entrega hacia `Clientes` y factura con timbrado vigente. |
| **Rotura, vencimiento o extravío** | **Inventario → Ajuste / Pérdida** | Mueve stock desde `Tu Depósito -> Registro de Mermas` dejando motivo y asiento contable. |
| **Traslado físico en ruta entre depósitos** | **Inventario → Notas de Remisión** | Genera comprobante legal DNIT vinculado al traslado interno. |

### Cómo registrar una pérdida o ajuste paso a paso

1. Presioná **Ajuste / Pérdida** en **Inventario** (o el botón de ajuste en la tarjeta del producto).
2. Verificá el producto (podés escanear el código de barras) y elegí el **Depósito de origen**.
3. Indicá la cantidad exacta y seleccioná el **Motivo**: *Merma o rotura*, *Producto vencido o dañado*, *Diferencia encontrada en depósito* o *Uso interno del negocio*.
4. Revisá el stock actual frente al stock resultante en la pantalla previa y hacé clic en **Confirmar registro**.
