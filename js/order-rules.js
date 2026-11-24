export function isValidServiceQuantity(unit, quantity) {
  const value = Number(quantity);
  if (!Number.isFinite(value)) return false;
  if (unit === 'kg' || unit === 'm2') {
    return value >= 0.5 && Number.isInteger(value * 2);
  }
  return value >= 1 && Number.isInteger(value);
}
