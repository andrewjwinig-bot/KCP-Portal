// SUITE WALLS (owner, 12/2026: "the walls dont match exactly to the floorplan").
// A test-fit never moves a wall, so a suite's rooms are ONE thing, kept here:
// laid over every layout served for the suite, a saved one included, so a
// layout saved before a wall was corrected shows the corrected walls.
// 4080-208 is read off the architect's plan ("Eight Neshaminy Suite
// 208_4,342 sf.pdf", 2020 relocation): Lunch's chamfered corner, Storage's
// V-shaped back, the 14'x13' office + entry vestibule, the corridor wall
// with the second entrance. testfits.test.ts pins the shipped layouts to it.

type Plan = Record<string, unknown>;

export const SUITE_ROOMS: Record<string, unknown[]> = {
  "4080-208": [
    {
      id: "r6tb6sxna",
      name: "Suite 208",
      type: "open",
      pts: [
        [0, 0],
        [16.188, 0],
        [16.188, 9.66],
        [13.49, 12.36],
        [16.52, 15.38],
        [11.04, 20.861],
        [0, 20.861],
      ],
      openings: [
        { id: "o-entry", edge: 2, t: 2.57, type: "door" },
        { id: "o-entry2", edge: 3, t: 3.42, type: "door" },
        { id: "rw0-0", edge: 0, t: 1.196, type: "window", w: 1.891 },
        { id: "rw0-1", edge: 0, t: 3.167, type: "window", w: 1.891 },
        { id: "rw0-2", edge: 0, t: 5.137, type: "window", w: 1.891 },
        { id: "rw0-3", edge: 0, t: 7.108, type: "window", w: 1.891 },
        { id: "rw0-4", edge: 0, t: 9.079, type: "window", w: 1.891 },
        { id: "rw0-5", edge: 0, t: 11.05, type: "window", w: 1.891 },
        { id: "rw0-6", edge: 0, t: 13.021, type: "window", w: 1.891 },
        { id: "rw0-7", edge: 0, t: 14.992, type: "window", w: 1.891 },
        { id: "rw5-0", edge: 5, t: 1.095, type: "window", w: 1.69 },
        { id: "rw5-1", edge: 5, t: 2.865, type: "window", w: 1.69 },
        { id: "rw5-2", edge: 5, t: 4.635, type: "window", w: 1.69 },
        { id: "rw5-3", edge: 5, t: 6.405, type: "window", w: 1.69 },
        { id: "rw5-4", edge: 5, t: 8.175, type: "window", w: 1.69 },
        { id: "rw5-5", edge: 5, t: 9.945, type: "window", w: 1.69 },
        { id: "rw6-0", edge: 6, t: 1.139, type: "window", w: 1.778 },
        { id: "rw6-1", edge: 6, t: 2.997, type: "window", w: 1.778 },
        { id: "rw6-2", edge: 6, t: 4.856, type: "window", w: 1.778 },
        { id: "rw6-3", edge: 6, t: 6.714, type: "window", w: 1.778 },
        { id: "rw6-4", edge: 6, t: 8.572, type: "window", w: 1.778 },
        { id: "rw6-5", edge: 6, t: 10.431, type: "window", w: 1.778 },
        { id: "rw6-6", edge: 6, t: 12.289, type: "window", w: 1.778 },
        { id: "rw6-7", edge: 6, t: 14.147, type: "window", w: 1.778 },
        { id: "rw6-8", edge: 6, t: 16.005, type: "window", w: 1.778 },
        { id: "rw6-9", edge: 6, t: 17.864, type: "window", w: 1.778 },
        { id: "rw6-10", edge: 6, t: 19.722, type: "window", w: 1.778 },
      ],
      shell: true,
    },
    {
      id: "rqjugpshs",
      name: "Conference",
      type: "meeting",
      pts: [
        [0, 0],
        [6.187, 0],
        [6.187, 3.078],
        [0, 3.078],
      ],
      openings: [{ id: "o0fncy33l", edge: 2, t: 0.6, type: "door" }],
    },
    {
      id: "rusjtkdmu",
      name: "Private office",
      type: "office",
      pts: [
        [6.187, 0],
        [9.235, 0],
        [9.235, 3.78],
        [6.187, 3.78],
      ],
      openings: [{ id: "otvucgtyl", edge: 2, t: 2.5, type: "door" }],
    },
    {
      id: "r3tnfmr6x",
      name: "Lunch",
      type: "kitchen",
      pts: [
        [6.17, 5.84],
        [8.7, 5.84],
        [8.7, 6.64],
        [9.2, 7.15],
        [9.2, 11.31],
        [6.17, 11.31],
      ],
      openings: [{ id: "oozg094wu", edge: 5, t: 0.53, type: "door" }],
    },
    {
      id: "rke6hfco3",
      name: "Storage",
      type: "storage",
      pts: [
        [13.41, 7.49],
        [16.188, 7.49],
        [16.188, 9.66],
        [14.75, 11.1],
        [13.41, 9.76],
      ],
      openings: [{ id: "o5qxqsl5j", edge: 0, t: 0.64, type: "door" }],
    },
    {
      id: "rfk56rrjx",
      name: "Reception",
      type: "reception",
      pts: [
        [9.2, 7.49],
        [10.69, 7.49],
        [13.41, 7.49],
        [13.41, 9.76],
        [14.75, 11.1],
        [13.49, 12.36],
        [13.21, 12.07],
        [12.55, 11.31],
        [9.2, 11.31],
      ],
      openings: [{ id: "o-rec-sw", edge: 6, t: 0.5, type: "door" }],
      wall: "none",
      edges: {
        "1": { wall: "solid" },
        "5": { wall: "solid" },
        "6": { wall: "solid" },
        "7": { wall: "solid" },
      },
    },
  ],
};

/** The plan with the suite's canonical rooms laid over its first floor. */
export function withSuiteRooms(unit: string, plan: Plan): Plan {
  const rooms = SUITE_ROOMS[unit.toUpperCase()];
  const floors = plan.floors as Array<Record<string, unknown>> | undefined;
  if (!rooms || !floors?.length) return plan;
  return {
    ...plan,
    floors: [
      { ...floors[0], rooms: structuredClone(rooms) },
      ...floors.slice(1),
    ],
  };
}
