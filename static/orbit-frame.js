import { Vector3 } from "three";

const screenMargin = .9;
const up = new Vector3(0, 1, 0);

// Work in the proposed camera's coordinate system. At each corner's depth,
// its horizontal and vertical coordinates must fit inside the frustum.
export function frameOrbit(bounds, camera, target, distanceMultiplier = 1, sections = [bounds]) {
  const center = bounds.getCenter(new Vector3());
  const direction = camera.position.clone().sub(target);
  const distance = direction.length();
  direction.normalize();
  const right = new Vector3().crossVectors(up, direction).normalize();
  const vertical = new Vector3().crossVectors(direction, right);
  const pan = target.clone().sub(center);
  const tangent = Math.tan(camera.fov * Math.PI / 360) * screenMargin;
  const horizontal = tangent * camera.aspect;
  const points = [];

  let clearance = 0;
  let frameLeft = -Infinity, frameRight = Infinity;
  let frameBottom = -Infinity, frameTop = Infinity;
  for (const section of sections) {
    for (const x of [section.min.x, section.max.x]) {
      for (const y of [section.min.y, section.max.y]) {
        for (const z of [section.min.z, section.max.z]) {
          const corner = new Vector3(x, y, z).sub(center);
          const point = { x: corner.dot(right), y: corner.dot(vertical), depth: corner.dot(direction) };
          points.push(point);
          clearance = Math.max(clearance, point.depth + camera.near * 2);
          frameLeft = Math.max(frameLeft, point.x + point.depth * horizontal);
          frameRight = Math.min(frameRight, point.x - point.depth * horizontal);
          frameBottom = Math.max(frameBottom, point.y + point.depth * tangent);
          frameTop = Math.min(frameTop, point.y - point.depth * tangent);
        }
      }
    }
  }

  const fit = Math.max(clearance, (frameLeft - frameRight) / (2 * horizontal), (frameBottom - frameTop) / (2 * tangent));
  const wantedDistance = distanceMultiplier > 1 ? fit * distanceMultiplier : distance + pan.dot(direction);
  const safeDistance = Math.min(fit * 4, Math.max(fit + .001, wantedDistance));
  let left = -Infinity, rightEdge = Infinity, bottom = -Infinity, top = Infinity;
  for (const point of points) {
    const depth = safeDistance - point.depth;
    left = Math.max(left, point.x - depth * horizontal);
    rightEdge = Math.min(rightEdge, point.x + depth * horizontal);
    bottom = Math.max(bottom, point.y - depth * tangent);
    top = Math.min(top, point.y + depth * tangent);
  }
  if (vertical.y > 1e-6) {
    bottom = Math.max(bottom, (bounds.min.y + .45 - center.y - direction.y * safeDistance) / vertical.y);
  }

  const clampPan = (value, min, max) => Math.min(max, Math.max(min, value));
  const centered = distanceMultiplier > 1;
  const horizontalPan = centered ? (left + rightEdge) / 2 : clampPan(pan.dot(right), left, rightEdge);
  const verticalPan = centered && bottom <= top ? (bottom + top) / 2 : clampPan(pan.dot(vertical), bottom, top);
  target.copy(center).addScaledVector(right, horizontalPan).addScaledVector(vertical, verticalPan);
  camera.position.copy(target).addScaledVector(direction, safeDistance);
  camera.lookAt(target);
}
