// XY floor geometry uses world X/Z. The same solids that are drawn supply the
// walkable clearance map, including door jambs, open door leaves and furniture.
const clearance = .19;
const pad = .008;
const epsilon = .00002;
const point = (x, z) => ({ x, z });
const metric = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const centerOf = r => point(r.x + r.width / 2, r.z + r.length / 2);
const asBox = r => ({ x0: r.x, x1: r.x + r.width, z0: r.z, z1: r.z + r.length });
const axes = [["x", "x0", "x1"], ["z", "z0", "z1"]];
const expand = r => ({ x0: r.x0 - clearance, x1: r.x1 + clearance,
  z0: r.z0 - clearance, z1: r.z1 + clearance });

function segmentHits(a, b, rect) {
  let enter = 0, leave = 1;
  for (const [axis, low, high] of axes) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < epsilon) {
      if (a[axis] < rect[low] || a[axis] > rect[high]) return false;
      continue;
    }
    const first = (rect[low] - a[axis]) / delta, last = (rect[high] - a[axis]) / delta;
    enter = Math.max(enter, Math.min(first, last));
    leave = Math.min(leave, Math.max(first, last));
    if (leave < enter) return false;
  }
  return true;
}

function lowerBound(values, value) {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

class Queue {
  entries = [];

  push(id, priority) {
    const item = { id, priority };
    const entries = this.entries;
    let index = entries.length;
    entries.push(item);
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (entries[parent].priority <= priority) break;
      entries[index] = entries[parent];
      index = parent;
    }
    entries[index] = item;
  }

  pop() {
    const entries = this.entries;
    const first = entries[0], last = entries.pop();
    if (entries.length) {
      let index = 0;
      while (index * 2 + 1 < entries.length) {
        let child = index * 2 + 1;
        if (child + 1 < entries.length && entries[child + 1].priority < entries[child].priority) child++;
        if (entries[child].priority >= last.priority) break;
        entries[index] = entries[child];
        index = child;
      }
      entries[index] = last;
    }
    return first.id;
  }

  get length() { return this.entries.length; }
}

export class WalkableFloor {
  constructor(surfaces, solids, landmarks) {
    this.surfaces = surfaces.map(asBox);
    this.blockers = solids.map(expand);
    this.surfaceEdges = axes.map(([, low, high]) =>
      this.surfaces.flatMap(r => [r[low] - clearance, r[low] + clearance, r[high] - clearance, r[high] + clearance]));
    [this.x, this.z] = axes.map(([axis, low, high], index) => {
      const min = Math.min(...this.surfaces.map(r => r[low]));
      const max = Math.max(...this.surfaces.map(r => r[high]));
      const edges = this.blockers.flatMap(r => [r[low] - pad, r[low], r[high], r[high] + pad]);
      const values = [...landmarks.map(p => p[axis]), ...edges, ...this.surfaceEdges[index],
        ...this.surfaceEdges[index].flatMap(v => [v - pad, v + pad])];
      return [...new Set(values.filter(v => v >= min && v <= max).map(v => Number(v.toFixed(5))))].sort((a, b) => a - b);
    });
    this.width = this.x.length;
    this.size = this.width * this.z.length;
    this.blocked = new Uint8Array(this.size);
    for (let row = 0; row < this.z.length; row++) {
      for (let col = 0; col < this.width; col++) {
        if (!this.supported(this.x[col], this.z[row])) this.blocked[row * this.width + col] = 1;
      }
    }
    for (const r of this.blockers) {
      const first = lowerBound(this.x, r.x0 - epsilon);
      for (let row = lowerBound(this.z, r.z0 - epsilon); row < this.z.length && this.z[row] <= r.z1 + epsilon; row++) {
        for (let col = first; col < this.width && this.x[col] <= r.x1 + epsilon; col++) this.blocked[row * this.width + col] = 1;
      }
    }
  }

  supported(x, z) {
    // All four corners of the walking clearance square must remain on a slab.
    for (const dx of [-clearance, clearance]) for (const dz of [-clearance, clearance]) {
      if (!this.surfaces.some(r => x + dx >= r.x0 - epsilon && x + dx <= r.x1 + epsilon &&
          z + dz >= r.z0 - epsilon && z + dz <= r.z1 + epsilon)) return false;
    }
    return true;
  }

  clearSegment(a, b) {
    if (this.blockers.some(r => segmentHits(a, b, r))) return false;
    const times = [0, 1];
    axes.forEach(([axis], index) => {
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) < epsilon) return;
      for (const edge of this.surfaceEdges[index]) {
        const t = (edge - a[axis]) / delta;
        if (t > 0 && t < 1) times.push(t);
      }
    });
    times.sort((p, q) => p - q);
    for (let i = 0; i + 1 < times.length; i++) {
      const t = (times[i] + times[i + 1]) / 2;
      if (!this.supported(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return this.supported(a.x, a.z) && this.supported(b.x, b.z);
  }

  node(p) {
    const col = lowerBound(this.x, p.x - epsilon), row = lowerBound(this.z, p.z - epsilon);
    if (Math.abs(this.x[col] - p.x) >= epsilon || Math.abs(this.z[row] - p.z) >= epsilon ||
        col >= this.width || row >= this.z.length) return -1;
    return row * this.width + col;
  }

  coords(id) { return point(this.x[id % this.width], this.z[Math.floor(id / this.width)]); }

  neighbors(id, visit) {
    const col = id % this.width, row = Math.floor(id / this.width), w = this.width;
    if (col > 0 && !this.blocked[id - 1]) visit(id - 1, this.x[col] - this.x[col - 1]);
    if (col < w - 1 && !this.blocked[id + 1]) visit(id + 1, this.x[col + 1] - this.x[col]);
    if (row > 0 && !this.blocked[id - w]) visit(id - w, this.z[row] - this.z[row - 1]);
    if (row < this.z.length - 1 && !this.blocked[id + w]) visit(id + w, this.z[row + 1] - this.z[row]);
  }

  reachable(start) {
    const seen = new Uint8Array(this.size);
    if (start < 0 || this.blocked[start]) return seen;
    const queue = new Int32Array(this.size);
    queue[0] = start;
    seen[start] = 1;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      this.neighbors(queue[head], next => {
        if (!seen[next]) {
          seen[next] = 1;
          queue[tail++] = next;
        }
      });
    }
    return seen;
  }

  viewpoint(area, reachable) {
    const center = area.center || centerOf(area.rect);
    const r = asBox(area.rect);
    const inset = area.room ? .22 : .1;
    const nearby = this.blockers.filter(box => box.x1 > r.x0 - 1 && box.x0 < r.x1 + 1 &&
      box.z1 > r.z0 - 1 && box.z0 < r.z1 + 1);
    const comfort = Math.min(.85, Math.min(area.rect.width, area.rect.length) * .24);
    let best = -1, score = Infinity;
    const first = lowerBound(this.x, r.x0 + inset - epsilon);
    for (let row = lowerBound(this.z, r.z0 + inset - epsilon); row < this.z.length && this.z[row] <= r.z1 - inset + epsilon; row++) {
      for (let col = first; col < this.width && this.x[col] <= r.x1 - inset + epsilon; col++) {
        const id = row * this.width + col;
        if (!reachable[id]) continue;
        const x = this.x[col], z = this.z[row];
        const distance = (x - center.x) ** 2 + (z - center.z) ** 2;
        if (distance >= score) continue;
        let clearanceSquared = Math.min(comfort ** 2, (x - r.x0) ** 2, (x - r.x1) ** 2,
          (z - r.z0) ** 2, (z - r.z1) ** 2);
        for (const box of nearby) {
          const dx = Math.max(0, box.x0 - x, x - box.x1);
          const dz = Math.max(0, box.z0 - z, z - box.z1);
          clearanceSquared = Math.min(clearanceSquared, dx * dx + dz * dz);
        }
        const candidate = distance + 4 * (comfort ** 2 - clearanceSquared);
        if (candidate < score) { score = candidate; best = id; }
      }
    }
    return best;
  }

  floorView(origin, area) {
    const bounds = asBox(area.rect);
    const center = area.center;
    const forward = Math.atan2(center.z - origin.z, center.x - origin.x);
    // Prefer a patch of exposed flooring, rather than looking down into a bed or countertop.
    for (const distance of [.95, .68, .42]) {
      for (const direction of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const angle = forward + direction * Math.PI / 4;
        const target = point(origin.x + Math.cos(angle) * distance, origin.z + Math.sin(angle) * distance);
        if (target.x > bounds.x0 && target.x < bounds.x1 && target.z > bounds.z0 &&
            target.z < bounds.z1 && this.clearSegment(origin, target)) return target;
      }
    }
    return origin;
  }

  path(from, to) {
    if (from === to) return [this.coords(from)];
    const start = this.coords(from), goal = this.coords(to);
    if (this.clearSegment(start, goal)) return [start, goal];
    const score = new Float64Array(this.size).fill(Infinity);
    const previous = new Int32Array(this.size).fill(-1);
    const closed = new Uint8Array(this.size);
    const queue = new Queue();
    score[from] = 0;
    queue.push(from, 0);
    while (queue.length) {
      const id = queue.pop();
      if (id === to) break;
      if (closed[id]) continue;
      closed[id] = 1;
      this.neighbors(id, (next, length) => {
        const candidate = score[id] + length;
        if (closed[next] || candidate >= score[next]) return;
        score[next] = candidate;
        previous[next] = id;
        const p = this.coords(next);
        queue.push(next, candidate + Math.abs(p.x - goal.x) + Math.abs(p.z - goal.z));
      });
    }
    if (previous[to] < 0) throw new Error("No connected walking route is available.");
    const path = [];
    for (let id = to; id >= 0; id = previous[id]) path.push(this.coords(id));
    path.reverse();
    const smooth = [path[0]];
    // Keep verified line-of-sight shortcuts. Their clearance is also used by tests.
    for (let i = 0; i + 1 < path.length;) {
      let end = path.length - 1;
      while (end > i + 1 && !this.clearSegment(path[i], path[end])) end--;
      if (!this.clearSegment(path[i], path[end])) throw new Error("A walking segment lost its clearance.");
      smooth.push(path[end]);
      i = end;
    }
    return smooth;
  }
}

function area(id, name, rect, room = false, center = null) {
  return { id, name, rect, room, center: center || centerOf(rect) };
}

function floorAreas(plan, navigation, level) {
  const roof = level === plan.floors.length;
  const fp = roof ? plan.roof.footprint : plan.floors[level].footprint;
  if (roof) {
    return [area("roof", "Rooftop terrace", fp, false,
      point(fp.x + fp.width * .68, fp.z + fp.length * .67)),
    area("lookout", "Roof overlook", fp, false,
      point(fp.x + fp.width * .77, fp.z + fp.length * .22))];
  }
  const floor = plan.floors[level];
  const areas = floor.rooms.map((room, i) => area(level + ":" + i, room.name, room, true));
  const corridor = floor.corridor;
  areas.push(area("corridor", "Main corridor", corridor, false,
    point(corridor.x + corridor.width / 2, corridor.z + corridor.length * .6)));
  if (floor.balconyRect) areas.push(area("balcony", "Balcony", floor.balconyRect));
  if (floor.belowGrade && plan.ramp) areas.push(area("basement-parking", "Basement parking",
    { ...plan.ramp.bay, height: floor.ceiling }));
  if (level === (plan.groundIndex ?? 0)) {
    if (navigation.garden) areas.push(area("garden", "Garden", navigation.garden));
    for (const [index, bay] of plan.garage.entries()) {
      const name = plan.garage.length === 1 ? "Parking" : "Parking bay " + (index + 1);
      areas.push(area("parking-" + index, name, { ...bay, height: navigation.parkingHeight }));
    }
  }
  return areas;
}

function stairLandings(stairs) {
  if (!stairs) return { low: null, high: null };
  if (stairs.portals) return { low: point(...stairs.portals.low), high: point(...stairs.portals.high) };
  const direction = stairs.reversed ? -1 : 1;
  if (stairs.path) {
    const [x, z] = stairs.path[0], [endX, endZ] = stairs.path.at(-1);
    return { low: point(x, z - direction * .64), high: point(endX, endZ - direction * .64) };
  }
  const center = stairs.x + stairs.width / 2;
  const start = stairs.z + (stairs.reversed ? stairs.length : 0);
  const end = start + direction * stairs.length;
  return { low: point(center, start - direction * .64), high: point(center, end + direction * .64) };
}

export function stairPoints(plan, from, to) {
  const lower = Math.min(from, to), upper = Math.max(from, to);
  const bottom = plan.floors[lower].y, top = plan.floors[upper]?.y ?? plan.roof.y;
  const { stairs } = plan;
  const landings = stairLandings(stairs);
  const start = stairs.z + (stairs.reversed ? stairs.length : 0);
  const end = stairs.z + (stairs.reversed ? 0 : stairs.length);
  const path = stairs.path || [[landings.low.x, start, 0], [landings.high.x, end, 1]];
  const points = [ { ...landings.low, y: bottom, floor: lower },
    ...path.map(([x, z, fraction]) => ({ x, z, y: bottom + (top - bottom) * fraction, floor: fraction === 1 ? upper : lower })),
    { ...landings.high, y: top, floor: upper } ];
  return from < to ? points : points.reverse();
}

export function makeNavigationFloor(plan, navigation, level) {
  const roof = level === plan.floors.length;
  const [x, z, dx, dz] = plan.entrance;
  const { low, high } = stairLandings(plan.stairs);
  const setback = dx > 0 ? x : dx < 0 ? plan.plot.width - x : dz > 0 ? z : plan.plot.length - z;
  const distance = Math.max(.28, Math.min(.63, setback - .31));
  const outside = point(x - dx * distance, z - dz * distance);
  const inside = point(x + dx * .66, z + dz * .66);
  const ground = plan.groundIndex ?? 0;
  const entry = level === ground ? outside : level === 0 ? low : high;
  const departure = plan.floors[level]?.flight ? low : null;
  const balcony = plan.floors[level]?.balconyRect;
  const plot = { x: 0, z: 0, width: plan.plot.width, length: plan.plot.length };
  const footprint = roof ? plan.roof.footprint : plan.floors[level].footprint;
  const surfaces = level === ground ? [plot] : [footprint, ...(balcony ? [balcony] : [])];
  const solids = [...(roof ? navigation.roof : navigation.levels[level])];
  let gateOutside, gateInside;
  if (level === ground) {
    solids.push(...navigation.site);
    const gate = plan.gateLayout;
    if (gate) {
      const [dx, dz] = gate.inward;
      gateOutside = point(gate.x - dx * .65, gate.z - dz * .65);
      gateInside = point(gate.x + dx * .42, gate.z + dz * .42);
      // The approach shares a strip with the plot so rounded gate coordinates leave no gap.
      surfaces.push(gate.horizontal ?
        { x: gate.start, z: gate.z + Math.min(-dz * 1.04, dz * .08), width: gate.end - gate.start, length: 1.12 } :
        { x: gate.x + Math.min(-dx * 1.04, dx * .08), z: gate.start, width: 1.12, length: gate.end - gate.start });
    }
  }
  // Stair connections are handled separately. Ordinary floor paths keep clear of the shaft.
  if (plan.stairs) solids.push(asBox(plan.stairs));
  const areas = floorAreas(plan, navigation, level);
  const grid = new WalkableFloor(surfaces, solids, [entry, departure, high, gateOutside, gateInside, level === ground ? inside : null,
    ...areas.map(item => item.center)].filter(Boolean));
  return { grid, areas, entry, inside: level === ground ? inside : entry, departure, landing: high, gateOutside, gateInside,
    name: roof ? "Rooftop" : plan.floors[level].name, y: roof ? plan.roof.y : plan.floors[level].y };
}

export function buildGuidedRoute(plan, navigation, selection, cache = new Map()) {
  const roofLevel = plan.floors.length;
  const highest = roofLevel - (plan.roof.open && plan.floors.at(-1).flight ? 0 : 1);
  const full = selection === "full";
  const ground = plan.groundIndex ?? 0;
  const first = full ? ground : Number(selection);
  if (!Number.isInteger(first) || first < 0 || first > highest) throw new Error("Choose an accessible storey.");
  const last = full ? highest : first;
  const floor = index => {
    if (!cache.has(index)) cache.set(index, makeNavigationFloor(plan, navigation, index));
    return cache.get(index);
  };
  const startFloor = floor(first);
  const steps = [];
  const inaccessible = [];
  const reached = new Set();
  let accessibleRooms = 0;
  let level = first;
  let current = startFloor.entry;
  const pose = (p, index) => ({ ...p, y: floor(index).y, floor: index });
  const origin = pose(current, first);

  function travel(index, destination, location) {
    const { grid } = floor(index);
    const path = grid.path(grid.node(current), grid.node(destination));
    if (path.length > 1) steps.push({ type: "walk", points: path.map(p => pose(p, index)), location });
    current = destination;
  }

  function stairs(from, to) {
    const points = stairPoints(plan, from, to);
    steps.push({ type: "stairs", points, location: "Staircase" });
    current = points.at(-1);
  }

  const { grid: approach, entry } = startFloor;
  const mainDoorClear = first !== ground || approach.clearSegment(entry, startFloor.inside);
  if (first === ground && mainDoorClear) {
    steps.push({ type: "walk", points: [pose(entry, ground), pose(startFloor.inside, ground)], location: "Main entrance" });
    current = startFloor.inside;
  }
  function inspect(index) {
    const data = floor(index);
    const reachable = data.grid.reachable(data.grid.node(current));
    if (!reachable.some(Boolean)) return null;
    reached.add(index);
    const remaining = [];
    for (const item of data.areas) {
      const id = data.grid.viewpoint(item, reachable);
      if (id < 0) inaccessible.push({ floor: data.name, name: item.name, room: item.room, reason: "No clear route" });
      else remaining.push({ ...item, p: data.grid.coords(id) });
    }
    accessibleRooms += remaining.filter(item => item.room).length;
    while (remaining.length) {
      remaining.sort((a, b) => Number(b.room) - Number(a.room) || metric(current, a.p) - metric(current, b.p));
      const item = remaining.shift();
      travel(index, item.p, item.name);
      const { width, length, height } = item.rect;
      const light = item.room ? plan.components?.[item.rect.uid + ":lighting"]?.position : null;
      steps.push({ type: "inspect", point: pose(item.p, index), target: item.center, id: item.id,
        floorTarget: data.grid.floorView(item.p, item), ceilingTarget: light ? point(light[0], light[2]) : null,
        room: item.room, dimensions: { width, length, height }, location: item.name });
    }
    return reachable;
  }
  if (mainDoorClear && full && ground > 0) {
    const basement = floor(0);
    const { grid, landing } = startFloor;
    const reach = grid.reachable(grid.node(current));
    const basementStart = basement.grid.node(basement.entry);
    if (reach[grid.node(landing)] && basementStart >= 0 && !basement.grid.blocked[basementStart]) {
      travel(ground, landing, "Basement staircase");
      stairs(ground, 0);
      inspect(0);
      travel(0, basement.entry, "Basement staircase");
      stairs(0, ground);
    }
  }
  for (; level <= last && mainDoorClear; level++) {
    const data = floor(level);
    const reachable = inspect(level);
    if (!reachable) break;
    if (level === last) break;
    const destination = data.departure;
    const next = floor(level + 1);
    const nextId = next.grid.node(next.landing);
    if (!destination || !reachable[data.grid.node(destination)] || nextId < 0 || next.grid.blocked[nextId]) break;
    travel(level, destination, "Staircase landing");
    stairs(level, level + 1);
  }

  for (let index = full ? 0 : first; index <= last; index++) {
    if (reached.has(index)) continue;
    const data = floor(index);
    inaccessible.push(...data.areas.map(item => ({ floor: data.name, name: item.name, room: item.room,
      reason: mainDoorClear ? "Entrance or stair landing is blocked" : "Main entrance is blocked" })));
  }
  if (!reached.size) return { origin, steps: [], accessibleRooms, inaccessible };
  for (let index = Math.max(...reached); index > first; index--) {
    travel(index, floor(index).landing, "Staircase landing");
    stairs(index, index - 1);
  }
  if (first === ground) {
    travel(ground, startFloor.inside, "Main entrance");
    steps.push({ type: "walk", points: [pose(startFloor.inside, ground), pose(entry, ground)], location: "Main entrance" });
  } else travel(first, startFloor.entry, "Staircase landing");
  return { origin, steps, accessibleRooms, inaccessible };
}
