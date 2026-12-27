// Orthographic projection. Positive Z points toward the viewer.
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = ([x,y,z], [a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
const unit = a => a.map(v => v / Math.hypot(...a));
const project = (basis, point) => basis.map(axis => dot(axis, point));

function vertices(sides) {
  const points = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    if (sides === 4) points.push([x,y,x*y]);
    if (sides === 6 || sides === 12) points.push([x,y,1], [x,y,-1]);
    const phi = (1 + Math.sqrt(5)) / 2;
    if (sides === 12 || sides === 20) {
      const a = sides === 12 ? x / phi : x;
      const b = y * phi;
      points.push([0,a,b], [a,b,0], [b,0,a]);
    }
  }
  if (sides === 8) return [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  if (sides === 10) {
    // Pentagonal trapezohedron with alternating heights around the equator.
    const h = 1.25;
    const offset = h * Math.tan(Math.PI / 10) ** 2;
    points.push([0,0,h], [0,0,-h]);
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5;
      points.push([Math.cos(angle), Math.sin(angle), (-1)**i * offset]);
    }
  }
  return points;
}

const models = new Map();
export function model(sides) {
  if (models.has(sides)) return models.get(sides);
  const points = vertices(sides);
  const radius = Math.max(...points.map(p => Math.hypot(...p)));
  const faces = [];
  // A hull face lies on a plane with all other vertices behind it.
  for (const [i, p] of points.entries()) {
    for (let j = i+1; j < points.length; j++) {
      for (let k = j+1; k < points.length; k++) {
        let normal = unit(cross(sub(points[j], p), sub(points[k], p)));
        if (dot(normal, p) < 0) normal = normal.map(v => -v);
        const distance = q => dot(normal, sub(q, p));
        if (points.some(q => distance(q) > 1e-7)) continue;
        const polygon = points.filter(q => Math.abs(distance(q)) < 1e-7);
        if (polygon[0] !== p || polygon[1] !== points[j] || polygon[2] !== points[k]) continue;
        const center = p.map((_, axis) => polygon.reduce((s,q) => s + q[axis], 0) / polygon.length);
        // Align a cube edge with the tray instead of balancing on a corner.
        let top = sides === 6
          ? p.map((v, axis) => (v + polygon[1][axis]) / 2)
          : p;
        // Pair each d4 face with a different apex on that face.
        if (sides === 4) {
          const opposite = points.findIndex(point => !polygon.includes(point));
          top = points[(opposite + 1) % 4];
        }
        const down = unit(sub(center, top));
        const right = cross(down, normal);
        const angle = q => Math.atan2(dot(sub(q,center), down), dot(sub(q,center), right));
        polygon.sort((a,b) => angle(a) - angle(b));
        const value = sides === 4 ? points.indexOf(top) + 1 : faces.length + 1;
        const face = {sides, polygon, center, basis: [right, down, normal], value};
        if (sides === 4) face.corners = polygon.map(point => points.indexOf(point) + 1);
        faces.push(face);
      }
    }
  }
  if (faces.length !== sides) throw new Error("Invalid die geometry");
  if (sides === 4) faces.sort((a,b) => a.value - b.value);
  const die = {faces, radius, points, floor: sides === 4 ? tetraFloor : trayNormal};
  models.set(sides, die);
  return die;
}

export function pose(face, remaining = 0, direction = 1) {
  // Rest a tetrahedron on three vertices, with the result facing forward.
  const tetra = face.sides === 4;
  const a = (tetra ? tetraTilt - Math.acos(1 / 3) : 0.23) + remaining * 10;
  const b = (tetra ? 0 : -0.18) + direction * remaining * 13;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return point => {
    const [x,y,z] = project(face.basis, point);
    const depth = sa*y + ca*z;
    return [cb*x + sb*depth, ca*y - sa*z, cb*depth - sb*x];
  };
}

export function percentile(value) {
  return [Math.floor(value % 100 / 10) * 10, value % 10];
}

// Screen Y increases downward. The tray tilts away from the camera.
// A lower viewing angle opens up the front triangle without hiding the apex.
const tetraTilt = 0.56;
const tetraFloor = [0, -Math.sin(tetraTilt), Math.cos(tetraTilt)];
const trayTilt = Math.atan(0.4);
const trayNormal = [0, -Math.sin(trayTilt), Math.cos(trayTilt)];
const light = [-0.24, -0.35, 0.8];


export function castShadow(point, height, floor = trayNormal) {
  const distance = (height + dot(point, floor)) / dot(light, floor);
  return point.map((v, i) => v - distance * light[i]);
}

// Bake the patina and lettering once in face coordinates so they rotate together.
const finishes = new WeakMap();

function finish(face, text) {
  if (!finishes.has(face)) finishes.set(face, new Map());
  const variants = finishes.get(face);
  if (variants.has(text)) return variants.get(text);

  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d");
  const offsets = face.polygon.map(p => sub(p, face.center));
  const radius = Math.max(...offsets.map(p => Math.hypot(...p)));
  const points = offsets.map(p => project(face.basis, p).map(v => v * 124 / radius));
  ctx.translate(128, 128);

  const copper = ctx.createLinearGradient(-80, -100, 65, 100);
  for (const [at, color] of [[0,"#ffe0b9"], [.28,"#b37155"], [.54,"#edb28c"], [1,"#874634"]]) {
    copper.addColorStop(at, color);
  }
  ctx.fillStyle = copper;
  ctx.fillRect(-128, -128, 256, 256);
  ctx.beginPath();
  for (const [x,y] of points) ctx.lineTo(x * .86, y * .86);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#552e23";
  ctx.stroke();
  const iron = ctx.createLinearGradient(-60, -80, 45, 90);
  iron.addColorStop(0, "#444143");
  iron.addColorStop(.55, "#28282b");
  iron.addColorStop(1, "#161619");
  ctx.fillStyle = iron;
  ctx.fill();
  ctx.strokeStyle = "#08090ab0";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Stable fine grain on both the metal rim and the recessed panel.
  const pixels = ctx.getImageData(0, 0, 256, 256);
  let seed = face.value;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = (seed / 2**32 - .5) * 58;
    for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] += grain;
  }
  ctx.putImageData(pixels, 0, 0);

  const triangle = points.length === 3;
  const kite = points.length === 4 && Math.min(...offsets.map(p => Math.hypot(...p))) < radius * .9;
  const size = face.corners ? 55 : kite ? 83 : triangle ? 96 : 119;
  const width = face.corners ? 34 : kite ? 83 : triangle ? 98 : 128;
  ctx.font = `bold ${size}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = "center";
  function engrave(digit) {
    const metrics = ctx.measureText(digit);
    const baseline = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
    ctx.fillStyle = "#0a0707";
    ctx.fillText(digit, 2, baseline + 5, width);
    ctx.fillStyle = "#ffdab1";
    ctx.fillText(digit, -1, baseline - 2, width);
    ctx.fillStyle = face.corners ? "#f2c59b" : copper;
    ctx.fillText(digit, 0, baseline, width);
  }
  if (face.corners) {
    points.forEach(([x, y], i) => {
      ctx.save();
      ctx.rotate(Math.atan2(x, -y));
      ctx.translate(0, -45);
      ctx.scale(1.08, 1.14);
      engrave(String(face.corners[i]));
      ctx.restore();
    });
  } else {
    engrave(text);
  }
  const texture = {tile, extent: radius * 128 / 124};
  variants.set(text, texture);
  return texture;
}

// Free fall followed by two shorter flights under the same acceleration.
export function dropHeight(progress) {
  const impact = 0.44;
  if (progress < impact) return 1 - (progress / impact) ** 2;
  const [start, end] = progress < 0.8 ? [impact, 0.8] : [0.8, 1];
  return (progress - start) * (end - progress) / (impact * impact);
}

function draw(canvas, die, value, label, progress, direction, flight) {
  const ctx = canvas.getContext("2d");
  const remaining = (1 - progress) ** 2;
  const rotate = pose(die.faces[value - 1], remaining, direction);
  const scale = (die.faces.length === 4 ? 101 : 87) / die.radius;
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const lift = dropHeight(progress);
  const support = Math.max(...die.points.map(p => -dot(rotate(p), die.floor)));
  const height = support + lift * 30 / scale;
  ctx.translate(140, 192 + die.floor[1] * height * scale);
  ctx.scale(scale, scale);

  // Project the light-facing polygons together so shared edges leave no seams.
  ctx.save();
  ctx.beginPath();
  for (const face of die.faces) {
    if (dot(rotate(face.basis[2]), light) <= 0) continue;
    face.polygon.forEach((p, i) => {
      const [x, y] = castShadow(rotate(p), height, die.floor);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }
  ctx.filter = `blur(${4 + 7 * lift}px)`;
  ctx.globalAlpha = 0.58 - 0.53 * lift;
  ctx.fillStyle = "#02130e";
  ctx.fill();
  ctx.restore();

  // Keep shadows inside the tray. Airborne dice share a viewport layer
  // so neither the scroll container nor another row can clip them.
  if (flight && lift > 0) {
    const rect = canvas.getBoundingClientRect();
    const pixel = rect.width / canvas.width;
    // Anchor the short drop to the final pose, even while corners rotate.
    const rest = pose(die.faces[value - 1]);
    const restingSupport = Math.max(...die.points.map(p => -dot(rest(p), die.floor)));
    const center = rect.top + pixel * (192 + die.floor[1] * restingSupport * scale);
    const layer = flight;
    const zoom = 1 + .09 * lift;
    const size = scale * pixel * zoom;
    const travel = Math.min(48 * pixel, Math.max(0, center - 90 * pixel * zoom));
    layer.save();
    layer.translate(rect.left + rect.width / 2, center - travel * lift);
    layer.scale(size, size);
    drawFaces(layer, die, rotate, label, scale);
    layer.restore();
    return;
  }
  drawFaces(ctx, die, rotate, label, scale);
}

function drawFaces(ctx, die, rotate, label, scale) {
  ctx.lineJoin = "round";
  for (const face of die.faces) {
    const [right, down, normal] = face.basis.map(rotate);
    if (normal[2] <= 0) continue;
    const brightness = dot(normal, light);
    ctx.strokeStyle = "#653e32";
    ctx.lineWidth = 1.5 / scale;
    ctx.beginPath();
    for (const p of face.polygon) {
      const [x,y] = rotate(p);
      ctx.lineTo(x,y);
    }
    ctx.closePath();
    ctx.stroke();
    const [x,y] = rotate(face.center);
    ctx.save();
    ctx.clip();
    ctx.transform(right[0],right[1],down[0],down[1],x,y);
    const {tile, extent} = finish(face, label(face.value));
    ctx.drawImage(tile, -extent, -extent, extent * 2, extent * 2);
    // Lighting follows orientation only, independent of the result and time.
    const fill = face.sides === 4 ? .26 : 0;
    ctx.globalAlpha = Math.min(.82, Math.max(0, .65 - brightness * .78 - fill));
    ctx.fillStyle = "#090709";
    ctx.fill();
    ctx.restore();
  }
}

export function play(stage, {sides, rounds}) {
  const die = model(sides === 100 ? 10 : sides);
  const renderers = new Map();
  const visible = new Set();
  const airborne = new Set();
  let firstFrame = true;
  const overlay = document.createElement("canvas");
  overlay.className = "dice-flight";
  overlay.setAttribute("aria-hidden", "true");
  let frame;
  const stop = () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    overlay.remove();
    stage.remove();
  };
  const start = performance.now();
  function paint(now) {
    frame = null;
    const progress = Math.min(1, (now - start) / 1500);
    try {
      // The canvas includes shadow padding. Measure its flex item instead,
      // so wrapped lines within a single round are checked independently.
      const bounds = stage.getBoundingClientRect();
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(innerHeight, bounds.bottom);
      for (const canvas of firstFrame ? visible : airborne) {
        const slot = canvas.parentElement.getBoundingClientRect();
        if (progress < 1 && slot.top >= top && slot.bottom <= bottom) {
          airborne.add(canvas);
        } else {
          airborne.delete(canvas);
        }
      }
      firstFrame = false;
      let flight;
      if (airborne.size) {
        if (!overlay.isConnected) document.body.append(overlay);
        const ratio = Math.min(devicePixelRatio, 2);
        const width = Math.round(overlay.clientWidth * ratio);
        const height = Math.round(overlay.clientHeight * ratio);
        if (overlay.width !== width) overlay.width = width;
        if (overlay.height !== height) overlay.height = height;
        const ctx = overlay.getContext("2d");
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, overlay.clientWidth, overlay.clientHeight);
        flight = ctx;
      } else {
        overlay.remove();
      }
      for (const canvas of visible) {
        renderers.get(canvas)(airborne.has(canvas) ? progress : 1, flight);
      }
      if (airborne.size) frame = requestAnimationFrame(paint);
    } catch {
      stop();
    }
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.width = 280;
        visible.add(entry.target);
      } else if (visible.delete(entry.target)) {
        airborne.delete(entry.target);
        // Release the backing bitmap while keeping the CSS layout stable.
        entry.target.width = 0;
      }
    }
    if (!frame && visible.size) frame = requestAnimationFrame(paint);
  });

  for (const [index, round] of rounds.entries()) {
    const row = document.createElement("div");
    row.className = "models";
    if (rounds.length > 1) {
      const heading = document.createElement("strong");
      heading.textContent = (index + 1) + "회";
      row.append(heading);
    }
    const chosen = round.faces.indexOf(round.chosen);
    round.faces.forEach((value, i) => {
      const group = document.createElement("span");
      group.className = i === chosen ? "picked" : "";
      const values = sides === 100 ? percentile(value) : [value];
      values.forEach((digit, position) => {
        const canvas = document.createElement("canvas");
        canvas.width = 0;
        canvas.height = 320;
        const label = n => sides !== 100 ? String(n) : String(n % 10) + (position ? "" : "0");
        const target = sides === 100 && !position ? digit / 10 : digit;
        const direction = (i + position) % 2 ? -1 : 1;
        renderers.set(canvas, (t, flight) => draw(canvas, die, target || 10, label, t, direction, flight));
        group.append(canvas);
      });
      row.append(group);
    });
    stage.append(row);
  }
  if (sides === 100) stage.prepend("십의 자리 + 일의 자리 · 00 + 0은 100");
  stage.hidden = false;
  for (const canvas of renderers.keys()) observer.observe(canvas);
  return stop;
}
