// Scroll the real, visible browser scroll container during an internal drag.
// A native HTML drag may suppress wheel events; edge scrolling needs no wheel.
const EDGE = 88;
const MAX_SPEED = 1100; // pixels/second

type Point = { x: number; y: number };
type ScrollArea = { element: Element; top: number; bottom: number };

function scrollAreas(hit: Element): ScrollArea[] {
  const areas: ScrollArea[] = [];
  const scrolling = document.scrollingElement;
  // Walk outside the manager as well: ChatGPT owns the surrounding scroller.
  for (let node: Element | null = hit; node && node !== scrolling; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (!/^(auto|scroll|overlay|hidden|clip)$/.test(overflow)) continue;
    const rect = node.getBoundingClientRect();
    const start = rect.top + node.clientTop;
    const end = start + node.clientHeight;
    if (/^(auto|scroll|overlay)$/.test(overflow) && node.scrollHeight > node.clientHeight + 1)
      areas.push({ element: node, top: start, bottom: end });
    // Clip the inner candidates to all enclosing scrollports.
    for (const area of areas) {
      area.top = Math.max(area.top, start, 0);
      area.bottom = Math.min(area.bottom, end, window.innerHeight);
    }
  }
  if (scrolling && scrolling.scrollHeight > scrolling.clientHeight + 1 &&
      !/^(hidden|clip)$/.test(getComputedStyle(scrolling).overflowY))
    areas.push({ element: scrolling, top: 0, bottom: window.innerHeight });
  return areas.filter(area => area.bottom > area.top);
}

function canScroll(element: Element, delta: number): boolean {
  return delta < 0 ? element.scrollTop > 0 : delta > 0 &&
    element.scrollTop + element.clientHeight < element.scrollHeight - 1;
}

function edgeSpeed(area: ScrollArea, y: number): number {
  if (y < area.top || y > area.bottom) return 0;
  const edge = Math.min(EDGE, (area.bottom - area.top) / 3);
  const up = Math.max(0, 1 - (y - area.top) / edge);
  const down = Math.max(0, 1 - (area.bottom - y) / edge);
  return MAX_SPEED * (down * down - up * up);
}

export function createDragScroller(root: HTMLElement, active: () => boolean,
                                   onHit: (hit: Element | null) => void) {
  let point: Point | null = null;
  let frame = 0, previous = 0, lastOver = 0;
  const hitAt = (p: Point) => {
    const hit = document.elementFromPoint(p.x, p.y);
    return hit && root.contains(hit) ? hit : null;
  };
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    point = null;
  }
  function tick(now: number) {
    frame = 0;
    if (!point || !root.isConnected || !active() || now - lastOver > 1800) {
      stop(); onHit(null); return;
    }
    const hit = hitAt(point);
    if (!hit) { stop(); onHit(null); return; }
    onHit(hit);
    const dt = previous ? Math.min(50, now - previous) : 16;
    previous = now;
    for (const area of scrollAreas(hit)) {
      const speed = edgeSpeed(area, point.y);
      if (!canScroll(area.element, speed)) continue;
      // Instant movement avoids queuing smooth-scroll animations each frame.
      area.element.scrollBy({ top: Math.sign(speed) * Math.max(1, Math.abs(speed) * dt / 1000), behavior: 'instant' });
      onHit(hitAt(point));
      frame = requestAnimationFrame(tick);
      return;
    }
    previous = 0;
  }
  function update(event: DragEvent) {
    point = { x: event.clientX, y: event.clientY };
    lastOver = performance.now();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function wheel(event: WheelEvent) {
    if (!active() || event.ctrlKey || !event.deltaY) return;
    const p = { x: event.clientX, y: event.clientY };
    const hit = hitAt(p);
    if (!hit) return;
    for (const area of scrollAreas(hit)) {
      if (!canScroll(area.element, event.deltaY)) continue;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? area.bottom - area.top : 1;
      event.preventDefault(); event.stopPropagation();
      area.element.scrollBy({ top: event.deltaY * scale, behavior: 'instant' });
      onHit(hitAt(p));
      return;
    }
  }
  return { update, wheel, stop };
}
