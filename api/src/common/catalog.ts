/** Crops and grades the platform trades in Phase 1, and the counties it serves. */
export const CROPS = [
  'Maize',
  'Irish potato',
  'Beans',
  'Wheat',
  'Tomatoes',
  'Onions',
  'Cabbage',
  'Kale (sukuma wiki)',
  'Avocado',
] as const;

export const GRADES = ['A', 'B', 'C'] as const;

export const COUNTIES = ['Uasin Gishu', 'Nandi', 'Trans Nzoia', 'Elgeyo-Marakwet', 'Baringo', 'Kericho', 'Bungoma', 'Kakamega'] as const;

export const PLATFORM_FEE_RATE = '0.02';
