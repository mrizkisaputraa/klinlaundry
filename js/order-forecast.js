const HISTORY_DAYS = 56;
const FORECAST_DAYS = 7;
const MIN_ORDER_COUNT = 14;
const MIN_ACTIVE_DAYS = 8;
const MIN_HISTORY_DAYS = 28;

/**
 * Predicts the next seven days of order volume with a ridge regression model.
 * Training uses daily order counts, a time trend, and weekday indicators.
 * Customer details are deliberately not read by this module.
 */
export function forecastDailyOrders(orders, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const firstDay = new Date(today);
  firstDay.setDate(firstDay.getDate() - HISTORY_DAYS);

  const counts = Array(HISTORY_DAYS).fill(0);
  const activeWeekdays = new Set();
  let orderCount = 0;
  let activeDays = 0;
  let earliestOrderDay = HISTORY_DAYS;

  for (const order of orders || []) {
    if (['cancelled', 'canceled', 'dibatalkan'].includes(String(order.status || '').toLowerCase())) continue;
    const createdAt = new Date(order.created_at);
    if (Number.isNaN(createdAt.getTime())) continue;

    const localOrderDay = new Date(createdAt.getFullYear(), createdAt.getMonth(), createdAt.getDate());
    const dayIndex = Math.round((localOrderDay - firstDay) / 86_400_000);
    if (dayIndex < 0 || dayIndex >= HISTORY_DAYS) continue;

    counts[dayIndex] += 1;
    orderCount += 1;
    earliestOrderDay = Math.min(earliestOrderDay, dayIndex);
    activeWeekdays.add(localOrderDay.getDay());
  }

  activeDays = counts.filter(count => count > 0).length;
  const hasEnoughHistory = earliestOrderDay <= HISTORY_DAYS - MIN_HISTORY_DAYS;
  if (orderCount < MIN_ORDER_COUNT || activeDays < MIN_ACTIVE_DAYS || activeWeekdays.size < 4 || !hasEnoughHistory) {
    return {
      available: false,
      orderCount,
      activeDays,
      reason: `Diperlukan minimal ${MIN_ORDER_COUNT} pesanan pada ${MIN_ACTIVE_DAYS} hari berbeda selama sekurangnya ${MIN_HISTORY_DAYS} hari.`,
    };
  }

  const features = counts.map((_, index) => regressionFeatures(index, weekdayForIndex(firstDay, index)));
  const coefficients = fitRidgeRegression(features, counts);
  if (!coefficients) {
    return { available: false, orderCount, activeDays, reason: 'Model belum dapat dipelajari dari riwayat pesanan.' };
  }

  const fitted = features.map(row => Math.max(0, dot(row, coefficients)));
  const mae = fitted.reduce((sum, value, index) => sum + Math.abs(counts[index] - value), 0) / counts.length;
  const daily = [];
  let total = 0;

  for (let offset = 0; offset < FORECAST_DAYS; offset += 1) {
    const date = new Date(today);
    date.setDate(date.getDate() + offset + 1);
    const dayIndex = HISTORY_DAYS + offset;
    const prediction = Math.max(0, dot(regressionFeatures(dayIndex, date.getDay()), coefficients));
    const count = Math.round(prediction);
    total += count;
    daily.push({
      label: date.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }),
      count,
    });
  }

  return { available: true, orderCount, activeDays, total, mae, daily };
}

function weekdayForIndex(firstDay, index) {
  const date = new Date(firstDay);
  date.setDate(date.getDate() + index);
  return date.getDay();
}

function regressionFeatures(dayIndex, weekday) {
  const features = [1, (dayIndex - (HISTORY_DAYS - 1) / 2) / (HISTORY_DAYS / 2)];
  for (let day = 1; day < 7; day += 1) features.push(weekday === day ? 1 : 0);
  return features;
}

function fitRidgeRegression(rows, values) {
  const featureCount = rows[0]?.length || 0;
  const matrix = Array.from({ length: featureCount }, () => Array(featureCount + 1).fill(0));

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    for (let left = 0; left < featureCount; left += 1) {
      for (let right = 0; right < featureCount; right += 1) matrix[left][right] += row[left] * row[right];
      matrix[left][featureCount] += row[left] * values[rowIndex];
    }
  }

  // A small ridge penalty stabilizes weekday estimates when some days are quiet.
  for (let index = 1; index < featureCount; index += 1) matrix[index][index] += 0.8;

  for (let pivot = 0; pivot < featureCount; pivot += 1) {
    let bestRow = pivot;
    for (let candidate = pivot + 1; candidate < featureCount; candidate += 1) {
      if (Math.abs(matrix[candidate][pivot]) > Math.abs(matrix[bestRow][pivot])) bestRow = candidate;
    }
    if (Math.abs(matrix[bestRow][pivot]) < 1e-10) return null;
    [matrix[pivot], matrix[bestRow]] = [matrix[bestRow], matrix[pivot]];

    const divisor = matrix[pivot][pivot];
    for (let column = pivot; column <= featureCount; column += 1) matrix[pivot][column] /= divisor;
    for (let row = 0; row < featureCount; row += 1) {
      if (row === pivot) continue;
      const factor = matrix[row][pivot];
      for (let column = pivot; column <= featureCount; column += 1) matrix[row][column] -= factor * matrix[pivot][column];
    }
  }

  const result = matrix.map(row => row[featureCount]);
  return result.every(Number.isFinite) ? result : null;
}

function dot(left, right) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0);
}
