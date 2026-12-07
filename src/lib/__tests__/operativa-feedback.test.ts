import { describe, expect, it } from 'vitest';
import { confirmarAccionPiso, emitirVibracionHaptica } from '../operativa-feedback';

describe('Feedback Háptico y Auditivo Sitto', () => {
  it('ejecuta funciones de feedback sin arrojar errores en entornos sin navegador', () => {
    expect(() => emitirVibracionHaptica('click')).not.toThrow();
    expect(() => confirmarAccionPiso('exito')).not.toThrow();
    expect(() => confirmarAccionPiso('bloqueo')).not.toThrow();
  });
});
