import confetti from 'canvas-confetti';

export function celebrate(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
  confetti({
    origin: {
      x: (rect.left + rect.width / 2) / window.innerWidth,
      y: (rect.top + rect.height / 2) / window.innerHeight,
    },
    colors: ['#a78bfa', '#64e8dd', '#ffc98b', '#eef2ff'],
    spread: 75,
    disableForReducedMotion: true,
  });
}
