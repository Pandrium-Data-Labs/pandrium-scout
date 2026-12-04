/** True on phones/tablets (finger input). Used to adapt keyboard behaviour, not layout. */
export const isTouch = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
