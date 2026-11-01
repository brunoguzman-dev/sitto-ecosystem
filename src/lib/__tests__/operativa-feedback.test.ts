import { describe, it, expect } from 'vitest';
import { interpretarCodigoBarra } from '../operativa-feedback';

describe('SITTO OPS — Feedback & Escaneo Rápido (operativa-feedback)', () => {
  describe('interpretarCodigoBarra', () => {
    it('detecta y clasifica un código de pallet ROCHXXXX', () => {
      const res = interpretarCodigoBarra('roch0108');
      expect(res.tipo).toBe('PALLET');
      expect(res.valorNormalizado).toBe('ROCH0108');
    });

    it('detecta y clasifica una posición de Almacén Seco (AMU)', () => {
      const res = interpretarCodigoBarra('amu-001-021-003');
      expect(res.tipo).toBe('UBICACION_AMU');
      expect(res.valorNormalizado).toBe('AMU-001-021-003');
    });

    it('detecta y clasifica una posición de Cámara Frío (PKC)', () => {
      const res = interpretarCodigoBarra('pkc-001-065-004');
      expect(res.tipo).toBe('UBICACION_PKC');
      expect(res.valorNormalizado).toBe('PKC-001-065-004');
    });

    it('detecta prefijos de legajos físicos o números de remito', () => {
      const res1 = interpretarCodigoBarra('Legajo #4092');
      expect(res1.tipo).toBe('LEGAJO');

      const res2 = interpretarCodigoBarra('Remito 881');
      expect(res2.tipo).toBe('LEGAJO');

      const res3 = interpretarCodigoBarra('4092');
      expect(res3.tipo).toBe('LEGAJO');
    });

    it('clasifica como DESCONOCIDO cadenas no estructuradas', () => {
      const res = interpretarCodigoBarra('texto-cualquiera-xyz');
      expect(res.tipo).toBe('DESCONOCIDO');
    });
  });
});
