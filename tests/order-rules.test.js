import assert from 'node:assert/strict';
import test from 'node:test';

import { isValidServiceQuantity } from '../js/order-rules.js';

test('kg and m2 quantities accept half-unit increments', () => {
  for (const unit of ['kg', 'm2']) {
    for (const quantity of [0.5, 1, 1.5, 12.5]) {
      assert.equal(isValidServiceQuantity(unit, quantity), true, `${unit} ${quantity}`);
    }
    for (const quantity of [0, 0.25, 1.25, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(isValidServiceQuantity(unit, quantity), false, `${unit} ${quantity}`);
    }
  }
});

test('pcs and pair quantities require positive whole numbers', () => {
  for (const unit of ['pcs', 'pair']) {
    for (const quantity of [1, 2, 100]) {
      assert.equal(isValidServiceQuantity(unit, quantity), true, `${unit} ${quantity}`);
    }
    for (const quantity of [0, 0.5, 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(isValidServiceQuantity(unit, quantity), false, `${unit} ${quantity}`);
    }
  }
});

test('quantity strings are normalized as numbers', () => {
  assert.equal(isValidServiceQuantity('kg', '1.5'), true);
  assert.equal(isValidServiceQuantity('pcs', '2'), true);
  assert.equal(isValidServiceQuantity('pcs', '2.5'), false);
});
