// One mark that slides from thing to thing, for pages without the motion package. The browser moves it.
// A new goal on the way starts from where the mark is.

type Spot = { x?: number; y: number; height?: number };

export function slider(mark: HTMLElement) {
  let shown = false;
  return (spot: Spot | undefined) => {
    if (!spot) {
      shown = false;
      mark.style.transition = 'opacity var(--quick)';
      mark.style.opacity = '0';
      return;
    }
    // It appears in place. Only a mark that is already there has somewhere to come from.
    mark.style.transition = shown ? 'transform var(--move), height var(--move), opacity var(--quick)' : 'opacity var(--quick)';
    mark.style.transform = `translate(${spot.x ?? 0}px, ${spot.y}px)`;
    if (spot.height !== undefined) mark.style.height = `${spot.height}px`;
    mark.style.opacity = '1';
    shown = true;
  };
}
