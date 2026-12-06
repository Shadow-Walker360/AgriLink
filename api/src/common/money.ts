import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const dec = (value: Decimal.Value) => new Decimal(value);

/** Rounds to whole shillings' cents (2 dp) and returns a plain string safe for numeric columns. */
export const toMoney = (value: Decimal.Value) => dec(value).toDecimalPlaces(2).toFixed(2);
export const toQty = (value: Decimal.Value) => dec(value).toDecimalPlaces(3).toFixed(3);
