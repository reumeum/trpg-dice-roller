import assert from "node:assert/strict";
import test from "node:test";
import {model, pose, percentile, castShadow, dropHeight} from "../static/js/dice-3d.js";

for (const sides of [6, 4, 8, 10, 12, 20]) {
  test(`d${sides} stops on each requested face`, () => {
    const {faces} = model(sides);
    assert.equal(faces.length, sides);
    for (let value = 1; value <= sides; value++) {
      const rotate = pose(faces[value - 1]);
      const depth = face => rotate(face.basis[2])[2];
      const front = [...faces].sort((a,b) => depth(b) - depth(a))[0];
      assert.equal(front.value, value);
      const minAlignment = sides === 4 ? 0.78 : 0.95;
      assert.ok(depth(front) > minAlignment);
      assert.ok(rotate(front.basis[1])[1] > minAlignment);
    }
  });
}

test("percentile dice cover 1 through 100", () => {
  for (let value = 1; value <= 100; value++) {
    const [tens, ones] = percentile(value);
    assert.equal(tens % 10, 0);
    assert.ok(tens >= 0 && tens <= 90 && ones >= 0 && ones <= 9);
    assert.equal(tens + ones || 100, value);
  }
});

test("shadows stay on the tray and extend down-right from the upper-left light", () => {
  for (const height of [0, 1, 2]) {
    const [x, y, z] = castShadow([0, 0, 0], height);
    assert.ok(Math.abs((z - 0.4*y) / Math.hypot(1, 0.4) + height) < 1e-9);
    if (height === 0) assert.equal(Math.hypot(x, y, z), 0);
    else assert.ok(x > 0 && y > 0);
  }
});

test("dice fall from above and rebound twice with decreasing height", () => {
  assert.equal(dropHeight(0), 1);
  assert.ok(dropHeight(.22) > .5);
  for (const t of [.44, .8, 1]) assert.equal(dropHeight(t), 0);
  assert.ok(1 > dropHeight(.62) && dropHeight(.62) > dropHeight(.9));
  assert.ok(dropHeight(.9) > 0);
});

test("d4 rests on three vertices for every result", () => {
  const {points, faces, floor} = model(4);
  for (const face of faces) {
    const heights = points.map(pose(face)).map(([, y, z]) => z * floor[2] + y * floor[1]);
    const base = Math.min(...heights);
    assert.equal(heights.filter(h => Math.abs(h - base) < 1e-9).length, 3);
  }
});

test("all three visible d4 faces show the requested number at the apex", () => {
  const {faces, points, floor} = model(4);
  for (let result = 1; result <= 4; result++) {
    const rotate = pose(faces[result - 1]);
    const apex = points[result - 1];
    const visible = faces.filter(face => rotate(face.basis[2])[2] > 0);
    assert.equal(visible.length, 3);
    for (const face of visible) {
      assert.equal(new Set(face.corners).size, 3);
      assert.equal(face.corners[face.polygon.indexOf(apex)], result);
      const height = ([, y, z]) => z * floor[2] + y * floor[1];
      assert.equal(height(rotate(apex)), Math.max(...face.polygon.map(p => height(rotate(p)))));
    }
  }
});
