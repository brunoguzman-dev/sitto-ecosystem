/**
 * Mapeo funcional de tipos de documento ERP para la interfaz de usuario.
 * Evita exponer códigos técnicos internos crudos ("ObjType 13", "GSNI", etc.)
 * en títulos, filtros y tablas visibles para el usuario.
 */
const ERP_DOCUMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  '4': 'Maestro de artículos',
  '13': 'Factura de clientes',
  '13R': 'Factura de reserva de clientes',
  '14': 'Nota de crédito de clientes',
  '15': 'Entrega / Remisión',
  '16': 'Devolución de venta',
  '17': 'Pedido de clientes',
  '18': 'Factura de proveedores',
  '18R': 'Factura de reserva de proveedores',
  '19': 'Nota de crédito de proveedores',
  '20': 'Recepción de mercadería',
  '21': 'Devolución a proveedores',
  '22': 'Pedido de compra',
  '23': 'Oferta de venta',
  '24': 'Pago recibido / Ingreso',
  '25': 'Depósito bancario',
  '30': 'Asiento contable',
  '46': 'Pago efectuado / Egreso',
  '57': 'Cheque emitido',
  '59': 'Entrada de mercancías',
  '60': 'Salida de mercancías',
  '63': 'Proyecto financiero',
  '64': 'Almacenes',
  '66': 'Lista de materiales',
  '67': 'Transferencia de stock',
  '69': 'Costos de importación / entrega',
  '97': 'Oportunidad comercial',
  '112': 'Documento preliminar',
  '156': 'Preparación y embalaje',
  '162': 'Revalorización de inventario',
  '171': 'Ficha de empleado',
  '176': 'Tarjeta de equipo',
  '182': 'Letras de cambio',
  '189': 'Base de soluciones',
  '190': 'Contrato de servicio',
  '191': 'Llamada de servicio',
  '198': 'Previsión de demanda',
  '199': 'Recomendaciones de pedido',
  '202': 'Orden de fabricación',
  '203': 'Anticipo de clientes',
  '204': 'Anticipo de proveedores',
  '205': 'Hoja de horas',
  '290': 'Recursos productivos',
  '540000006': 'Oferta de compra',
  '1470000113': 'Solicitud de compra',
  '1470000065': 'Conteo físico de inventario',
  '10000071': 'Ajuste / contabilización de stock',
  '1250000001': 'Solicitud de traslado',
  '234000031': 'Solicitud de devolución de venta',
  '234000032': 'Solicitud de devolución de compra',
};

export function getErpDocumentTypeLabel(objType: number | string | null | undefined): string {
  if (objType === null || objType === undefined) return 'Documento ERP';
  const key = String(objType).trim().toUpperCase();
  return ERP_DOCUMENT_TYPE_LABELS[key] ?? `Documento #${key}`;
}
