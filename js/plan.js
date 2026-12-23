// Rooms and levels of the villa, in metres.
export const F1 = .45, F2 = 4.05, ROOF = 7.25;
export const CLEAR = { 1: 3.3, 2: 3.2 };

/* ---------- rooms: rect is [x0, z0, x1, z1], stand is where you arrive, look is what you face ---------- */
export const ROOMS = [
  { id: 'living', f: 1, name: 'Living room', rect: [4.8, 6.5, 12.74, 10.64], stand: [7.35, 9.7], look: [10.7, 7.4], note: 'Opens straight off the front door, with sliding glass to the terrace.' },
  { id: 'dining', f: 1, name: 'Dining room', rect: [4.18, .26, 8.59, 3.9], stand: [7.9, 4.4], look: [6.0, 1.6], note: 'A round table for eight, between the kitchen and the living room.' },
  { id: 'kitchen', f: 1, name: 'Kitchen', rect: [.26, .26, 4.06, 3.9], stand: [3.7, 2.75], look: [.9, .9], note: 'Counters on three sides, open to the dining room.' },
  { id: 'bed-1', f: 1, name: 'Garden bedroom', rect: [8.71, .26, 12.74, 3.86], stand: [9.6, 3.35], look: [12, 1.3], note: 'A quiet bedroom at the back of the house.' },
  { id: 'bed-2', f: 1, name: 'Front bedroom', rect: [.26, 7.99, 4.55, 12.24], stand: [4.05, 8.95], look: [1.2, 11.2], note: 'Tall front window and a bathroom beside the door.' },
  { id: 'bath-1', f: 1, name: 'Bathroom 1', rect: [.26, 4.02, 3.16, 5.93], stand: [1.6, 5.55], look: [2.35, 4.22], note: 'Shower, washbasin and laundry corner.' },
  { id: 'bath-2', f: 1, name: 'Bathroom 2', rect: [.26, 6.05, 3.16, 7.87], stand: [1.6, 7.49], look: [2.35, 6.25], note: 'Serves the front bedroom.' },
  { id: 'family', f: 2, name: 'Family area', rect: [4.7, 4, 8.6, 10.64], stand: [7.9, 5.3], look: [5.6, 10.4], note: 'The heart of the upper floor, opening to the balcony.' },
  { id: 'study', f: 2, name: 'Study', rect: [4.7, .26, 8.59, 4], stand: [8.1, 3.9], look: [6, .8], note: 'An open study under the back window.' },
  { id: 'bed-3', f: 2, name: 'Main bedroom', rect: [8.78, 6.5, 12.74, 10.64], stand: [9.3, 7.7], look: [12.2, 10.2], note: 'Full-height glass looking onto the balcony.' },
  { id: 'bed-4', f: 2, name: 'Upper front bedroom', rect: [.26, 7.91, 4.55, 12.24], stand: [4.05, 8.95], look: [1.2, 11.4], note: 'Behind the tall framed window.' },
  { id: 'bed-5', f: 2, name: 'Upper garden bedroom', rect: [8.71, .26, 12.74, 3.86], stand: [9.75, 3.35], look: [12, 1.3], note: 'Back corner, with a fitted wardrobe.' },
  { id: 'bed-6', f: 2, name: 'Upper corner bedroom', rect: [.26, .26, 4.53, 3.82], stand: [3.5, 3.3], look: [1, 1.2], note: 'Back corner, with a fitted wardrobe.' },
  { id: 'bath-3', f: 2, name: 'Bathroom 3', rect: [.26, 3.94, 3.16, 5.86], stand: [1.6, 5.48], look: [2.35, 4.14], note: 'Shared by the upper bedrooms.' },
  { id: 'bath-4', f: 2, name: 'Bathroom 4', rect: [.26, 5.98, 3.16, 7.79], stand: [1.6, 7.41], look: [2.35, 6.18], note: 'Next to the upper front bedroom.' },
  { id: 'balcony', f: 2, name: 'Balcony', rect: [4.85, 10.95, 13, 12.8], stand: [5.6, 11.7], look: [13, 13.4], note: 'Runs the width of the upper floor under the roof.' },
];

// Height of the walking surface, following the stairs and the front steps.
export function groundAt(x, z, y) {
  if (x > 8.72 && x < 12.74 && z > 3.98 && z < 6.38) {
    const mid = (F1 + F2) / 2, c = (v) => Math.min(1, Math.max(0, v));
    if (x > 11.45) return mid;
    return z > 5.16 ? F1 + (mid - F1) * c((x - 8.85) / 2.6) : mid + (F2 - mid) * c((11.45 - x) / 2.6);
  }
  if (y > 2.6) return F2;
  if (x > 0 && x < 13 && z > 0 && z < 12.5) return F1;
  if (x > 4.8 && x < 8.6 && z >= 12.5 && z < 13.8) return F1 * (1 - (z - 12.5) / 1.3);
  return 0;
}
