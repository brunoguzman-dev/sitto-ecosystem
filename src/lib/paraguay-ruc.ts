// ============================================================================
// VALIDADOR ISOMÓRFICO DE RUC PARAGUAY (DNIT/SET — MÓDULO 11)
// Sin dependencias de Node.js para uso compartido en navegador, SSR y APIs.
// ============================================================================

export interface ParaguayTaxIdValidation {
  valid: boolean;
  docType: 'RUC' | 'CI';
  base: string;
  dvComputed?: number;
  formatted: string;
  error?: string;
}

/**
 * Calcula Dígito Verificador oficial DNIT/SET Paraguay (Módulo 11, base máxima 11).
 */
export function computeParaguayRucDv(rucBaseRaw: string): number {
  const normalized = rucBaseRaw.trim().toUpperCase();
  let numericStr = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      numericStr += normalized[i];
    } else if (ch >= 65 && ch <= 90) {
      numericStr += String(ch);
    }
  }
  if (numericStr.length === 0) return 0;

  let factor = 2;
  let total = 0;
  for (let i = numericStr.length - 1; i >= 0; i -= 1) {
    if (factor > 11) factor = 2;
    total += Number(numericStr[i]) * factor;
    factor += 1;
  }
  const resto = total % 11;
  return resto > 1 ? 11 - resto : 0;
}

export function validateParaguayRuc(rawRuc: string): ParaguayTaxIdValidation {
  const cleaned = rawRuc.trim().toUpperCase();
  const match = /^([A-Z0-9]{5,10})-(\d)$/.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      docType: 'RUC',
      base: '',
      dvComputed: 0,
      formatted: cleaned,
      error:
        'Formato de RUC paraguayo inválido. Use BASE-DV (ej. 80091234-9 o 80045112-0).',
    };
  }
  const base = match[1];
  const dvProvided = Number(match[2]);
  const dvComputed = computeParaguayRucDv(base);
  if (dvProvided !== dvComputed) {
    return {
      valid: false,
      docType: 'RUC',
      base,
      dvComputed,
      formatted: `${base}-${dvComputed}`,
      error: `Dígito verificador Módulo 11 inválido para '${base}': esperado -${dvComputed}, recibido -${dvProvided}.`,
    };
  }
  return {
    valid: true,
    docType: 'RUC',
    base,
    dvComputed,
    formatted: `${base}-${dvComputed}`,
  };
}
