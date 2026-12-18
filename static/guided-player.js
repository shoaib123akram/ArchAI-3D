const eyeHeight = 1.62;
const acceleration = 1.9;
const braking = 2.5;
const normalSpeed = 2.05;
const speeds = { slow: 1.2, normal: normalSpeed, fast: 3.35 };
const clamp = (number, low, high) => Math.min(high, Math.max(low, number));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
const wrapped = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const heading = (a, b) => Math.atan2(b.x - a.x, a.z - b.z);
const nearAngle = (from, target) => from + wrapped(target - from);
const turn = 2 * Math.PI;
const inspectionDuration = 17.55;

function inspectionFrames(step, pose, departure) {
  const { point, target } = step;
  const centered = Math.hypot(point.x - target.x, point.z - target.z) < .18;
  const side = Math.PI / 3;
  const left = nearAngle(pose.yaw, (centered ? pose.yaw : heading(point, target)) - side);
  const focus = left + side;
  const height = step.dimensions?.height;
  const ceiling = step.ceilingTarget ?? target;
  const flooring = step.floorTarget ?? target;
  const ceilingDistance = Math.hypot(point.x - ceiling.x, point.z - ceiling.z);
  const floorDistance = Math.hypot(point.x - flooring.x, point.z - flooring.z);
  const ceilingYaw = ceilingDistance > .18 ? nearAngle(focus + side, heading(point, ceiling)) : focus;
  const floorYaw = floorDistance > .18 ? nearAngle(ceilingYaw, heading(point, flooring)) : ceilingYaw;
  const up = height ? clamp(Math.atan2(height - eyeHeight, ceilingDistance), .50, 1.35) : .43;
  const down = -clamp(Math.atan2(eyeHeight, floorDistance), .53, 1.24);
  const panorama = nearAngle(floorYaw, focus);
  const end = panorama + turn;
  const exit = departure ? nearAngle(end, heading(point, departure)) : end;

  // Offsets are seconds at normal speed. The repeated poses give the eye time to settle.
  return [
    [0, pose.yaw, pose.pitch],
    [.40, pose.yaw, pose.pitch],
    [1.95, left, -.08],
    [3.55, focus + side, -.08],
    [5.10, ceilingYaw, up],
    [5.40, ceilingYaw, up],
    [7.10, floorYaw, down],
    [7.45, floorYaw, down],
    [9.00, panorama, -.10],
    [16.00, end, -.10],
    [inspectionDuration, exit, -.07],
  ];
}

function measure(step) {
  if (step.type === "inspect") {
    const duration = inspectionDuration;
    return { ...step, duration, weight: duration * normalSpeed };
  }
  const ends = [0];
  for (let i = 1; i < step.points.length; i++) {
    const a = step.points[i - 1], b = step.points[i];
    ends.push(ends.at(-1) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return { ...step, ends, weight: ends.at(-1) };
}

export class GuidedPlayer {
  status = "ready";
  speed = normalSpeed;

  setSpeed(value) {
    this.speed = speeds[value] || normalSpeed;
  }

  start(route) {
    this.route = route;
    this.steps = route.steps.map(measure);
    this.total = this.steps.reduce((sum, step) => sum + step.weight, 0);
    this.index = 0;
    this.done = 0;
    this.positionOnStep = 0;
    this.velocity = 0;
    this.visited = new Set();
    const firstWalk = this.steps.find(step => step.points?.length > 1);
    const startYaw = firstWalk ? heading(firstWalk.points[0], firstWalk.points[1]) : 0;
    this.pose = { ...route.origin, y: route.origin.y + eyeHeight, yaw: startYaw, pitch: -.07 };
    this.status = this.steps.length ? "running" : "blocked";
    this.beginStep();
  }

  beginStep() {
    const step = this.steps[this.index];
    if (!step) return;
    if (step.room) this.visited.add(step.id);
    if (step.type === "inspect") {
      const next = this.steps[this.index + 1];
      const departure = next?.points?.find(point => Math.hypot(point.x - step.point.x, point.z - step.point.z) > .01);
      this.inspection = inspectionFrames(step, this.pose, departure);
      this.inspectionFrame = 1;
    }
    this.positionOnStep = 0;
    this.velocity = 0;
  }

  pause() {
    if (this.status === "running") this.status = "paused";
  }

  resume() {
    if (this.status === "paused") this.status = "running";
  }

  stop() {
    if (this.status === "running" || this.status === "paused") this.status = "stopped";
  }

  next() {
    this.done += this.steps[this.index].weight;
    this.index++;
    if (this.index === this.steps.length) {
      this.positionOnStep = 0;
      this.status = "finished";
    } else this.beginStep();
  }

  walk(step, dt) {
    const remaining = step.weight - this.positionOnStep;
    const speed = step.type === "stairs" ? this.speed * .68 : this.speed;
    const targetSpeed = Math.min(speed, Math.sqrt(2 * braking * remaining));
    const oldSpeed = this.velocity;
    this.velocity += clamp(targetSpeed - this.velocity, -braking * dt, acceleration * dt);
    const movement = (oldSpeed + this.velocity) * .5 * dt;
    this.positionOnStep = remaining < .004 ? step.weight : Math.min(step.weight, this.positionOnStep + movement);
    let i = 1;
    while (i + 1 < step.ends.length && this.positionOnStep > step.ends[i]) i++;
    const from = step.points[i - 1], to = step.points[i];
    const t = clamp((this.positionOnStep - step.ends[i - 1]) / Math.max(1e-8, step.ends[i] - step.ends[i - 1]), 0, 1);
    const blend = 1 - Math.exp(-dt * 5.5);
    const look = heading(from, to);
    const pitch = step.type === "stairs" ? clamp((to.y - from.y) * .06, -.20, .16) : -.07;
    this.pose = { x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) + eyeHeight,
      z: mix(from.z, to.z, t), floor: t < .7 ? from.floor : to.floor,
      yaw: this.pose.yaw + wrapped(look - this.pose.yaw) * blend, pitch: mix(this.pose.pitch, pitch, blend) };
    if (this.positionOnStep >= step.weight) this.next();
  }

  inspect(step, dt) {
    const inspectionSpeed = this.speed / normalSpeed;
    this.positionOnStep = Math.min(step.duration, this.positionOnStep + dt * inspectionSpeed);
    const time = this.positionOnStep;
    const frames = this.inspection;
    while (this.inspectionFrame < frames.length - 1 && time > frames[this.inspectionFrame][0]) this.inspectionFrame++;
    const [fromTime, fromYaw, fromPitch] = frames[this.inspectionFrame - 1];
    const [toTime, toYaw, toPitch] = frames[this.inspectionFrame];
    const t = ease(clamp((time - fromTime) / (toTime - fromTime), 0, 1));
    this.pose = { ...step.point, y: step.point.y + eyeHeight,
      yaw: mix(fromYaw, toYaw, t), pitch: mix(fromPitch, toPitch, t) };
    if (time >= step.duration) this.next();
  }

  tick(dt) {
    if (this.status !== "running") return;
    const step = this.steps[this.index];
    if (step.type === "inspect") this.inspect(step, dt);
    else this.walk(step, dt);
  }

  snapshot() {
    const step = this.steps?.[this.index];
    const partial = step?.type === "inspect" ? this.positionOnStep * normalSpeed : this.positionOnStep || 0;
    return { status: this.status, pose: this.pose, index: this.index,
      kind: step?.type, location: step?.location, dimensions: step?.dimensions, visited: this.visited?.size || 0,
      total: this.route?.accessibleRooms || 0, inaccessible: this.route?.inaccessible || [],
      progress: this.status === "finished" ? 100 : Math.min(99, Math.floor(100 * (this.done + partial || 0) / (this.total || 1))) };
  }
}
