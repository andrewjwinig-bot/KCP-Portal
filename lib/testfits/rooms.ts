// SUITE WALLS (owner, 12/2026: "the walls dont match exactly to the floorplan").
// A test-fit never moves a wall, so a suite's rooms are ONE thing, kept here:
// laid over every layout served for the suite, a saved one included, so a
// layout saved before a wall was corrected shows the corrected walls.
// 4080-208 is read off the architect's plan ("Eight Neshaminy Suite
// 208_4,342 sf.pdf", 2020 relocation): Lunch's chamfered corner, Storage's
// V-shaped back, the 14'x13' office + entry vestibule, the corridor wall
// with the second entrance. Building 8 suites 218, 301, 105 and 106 (12/2026)
// are read off their own architect PDFs the same way. testfits.test.ts pins
// the shipped layouts to it.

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
  // 4080-218: read off the "Eight Neshaminy Suite 218" plan (4.38 pt/ft).
  "4080-218": [{"id": "r139824", "name": "Suite 218", "type": "open", "shell": true, "pts": [[0.522, 0], [19.053, 0], [19.053, 16.66], [11.148, 16.66], [11.148, 13.626], [3.758, 13.626], [1.183, 16.193], [0, 15.01], [2.143, 12.867], [2.143, 3.994], [0.522, 3.994]], "openings": [{"id": "o-entry", "edge": 6, "t": 0.835, "type": "door"}, {"id": "rw0-0", "edge": 0, "t": 1.116, "type": "window", "w": 1.731}, {"id": "rw0-1", "edge": 0, "t": 2.927, "type": "window", "w": 1.731}, {"id": "rw0-2", "edge": 0, "t": 4.738, "type": "window", "w": 1.731}, {"id": "rw0-3", "edge": 0, "t": 6.549, "type": "window", "w": 1.731}, {"id": "rw0-4", "edge": 0, "t": 8.36, "type": "window", "w": 1.731}, {"id": "rw0-5", "edge": 0, "t": 10.171, "type": "window", "w": 1.731}, {"id": "rw0-6", "edge": 0, "t": 11.982, "type": "window", "w": 1.731}, {"id": "rw0-7", "edge": 0, "t": 13.793, "type": "window", "w": 1.731}, {"id": "rw0-8", "edge": 0, "t": 15.604, "type": "window", "w": 1.731}, {"id": "rw0-9", "edge": 0, "t": 17.415, "type": "window", "w": 1.731}, {"id": "rw1-0", "edge": 1, "t": 1.112, "type": "window", "w": 1.724}, {"id": "rw1-1", "edge": 1, "t": 2.917, "type": "window", "w": 1.724}, {"id": "rw1-2", "edge": 1, "t": 4.721, "type": "window", "w": 1.724}, {"id": "rw1-3", "edge": 1, "t": 6.526, "type": "window", "w": 1.724}, {"id": "rw1-4", "edge": 1, "t": 8.33, "type": "window", "w": 1.724}, {"id": "rw1-5", "edge": 1, "t": 10.134, "type": "window", "w": 1.724}, {"id": "rw1-6", "edge": 1, "t": 11.939, "type": "window", "w": 1.724}, {"id": "rw1-7", "edge": 1, "t": 13.743, "type": "window", "w": 1.724}, {"id": "rw1-8", "edge": 1, "t": 15.548, "type": "window", "w": 1.724}]}, {"id": "r4ovbxh", "name": "I.T.", "type": "storage", "pts": [[0.522, 0], [2.143, 0], [2.143, 3.994], [0.522, 3.994]], "openings": [{"id": "o5mohkb", "edge": 1, "t": 2.018, "type": "door"}]}, {"id": "r636geb", "name": "Conference", "type": "meeting", "pts": [[14.043, 9.06], [19.053, 9.06], [19.053, 13.493], [14.043, 13.493]], "openings": [{"id": "o72o3u0", "edge": 3, "t": 3.862, "type": "door"}]}, {"id": "r8585n2", "name": "Break Room", "type": "kitchen", "pts": [[11.148, 13.626], [14.809, 13.626], [14.809, 16.66], [11.148, 16.66]], "openings": [{"id": "o9kkmib", "edge": 0, "t": 2.032, "type": "door"}]}, {"id": "rat91w5", "name": "Private Office", "type": "office", "pts": [[14.927, 13.598], [19.053, 13.598], [19.053, 16.66], [14.927, 16.66]], "openings": [{"id": "obubwzl", "edge": 3, "t": 2.484, "type": "door"}]}],
  // 4080-301: read off the Suite 301, the hatched area B on the third-floor plan (2.15 pt/ft).
  "4080-301": [{"id": "r1p2kd7", "name": "Suite 301", "type": "open", "shell": true, "pts": [[11.443, 0], [0, 11.443], [6.437, 11.471], [9.699, 14.718], [27.309, 14.718], [31.336, 10.705], [28.756, 8.125], [26.756, 10.11], [25.537, 8.905], [25.523, 3.999], [15.441, 3.999]], "openings": [{"id": "o-entry", "edge": 9, "t": 0.9, "type": "door"}, {"id": "rw1-0", "edge": 1, "t": 1.213, "type": "window", "w": 1.926}, {"id": "rw1-1", "edge": 1, "t": 3.219, "type": "window", "w": 1.926}, {"id": "rw1-2", "edge": 1, "t": 5.224, "type": "window", "w": 1.926}, {"id": "rw2-0", "edge": 2, "t": 0.907, "type": "window", "w": 1.314}, {"id": "rw2-1", "edge": 2, "t": 2.301, "type": "window", "w": 1.314}, {"id": "rw2-2", "edge": 2, "t": 3.695, "type": "window", "w": 1.314}, {"id": "rw3-0", "edge": 3, "t": 1.165, "type": "window", "w": 1.83}, {"id": "rw3-1", "edge": 3, "t": 3.075, "type": "window", "w": 1.83}, {"id": "rw3-2", "edge": 3, "t": 4.985, "type": "window", "w": 1.83}, {"id": "rw3-3", "edge": 3, "t": 6.895, "type": "window", "w": 1.83}, {"id": "rw3-4", "edge": 3, "t": 8.805, "type": "window", "w": 1.83}, {"id": "rw3-5", "edge": 3, "t": 10.715, "type": "window", "w": 1.83}, {"id": "rw3-6", "edge": 3, "t": 12.625, "type": "window", "w": 1.83}, {"id": "rw3-7", "edge": 3, "t": 14.535, "type": "window", "w": 1.83}, {"id": "rw3-8", "edge": 3, "t": 16.445, "type": "window", "w": 1.83}, {"id": "rw4-0", "edge": 4, "t": 1.088, "type": "window", "w": 1.675}, {"id": "rw4-1", "edge": 4, "t": 2.843, "type": "window", "w": 1.675}, {"id": "rw4-2", "edge": 4, "t": 4.598, "type": "window", "w": 1.675}]}],
  // 4080-105: read off the Suite 105 plan (5.7 pt/ft).
  "4080-105": [{"id": "r1wrbgw", "name": "Suite 105", "type": "open", "shell": true, "pts": [[4.476, 0], [13.272, 0], [13.272, 5.048], [19.422, 5.048], [19.422, 13.245], [2.021, 13.245], [0, 11.283], [3.273, 8.107], [3.273, 4.941], [4.476, 4.941]], "openings": [{"id": "o-entry", "edge": 0, "t": 8.181, "type": "door"}, {"id": "rw4-0", "edge": 4, "t": 1.153, "type": "window", "w": 1.807}, {"id": "rw4-1", "edge": 4, "t": 3.04, "type": "window", "w": 1.807}, {"id": "rw4-2", "edge": 4, "t": 4.927, "type": "window", "w": 1.807}, {"id": "rw4-3", "edge": 4, "t": 6.814, "type": "window", "w": 1.807}, {"id": "rw4-4", "edge": 4, "t": 8.7, "type": "window", "w": 1.807}, {"id": "rw4-5", "edge": 4, "t": 10.587, "type": "window", "w": 1.807}, {"id": "rw4-6", "edge": 4, "t": 12.474, "type": "window", "w": 1.807}, {"id": "rw4-7", "edge": 4, "t": 14.361, "type": "window", "w": 1.807}, {"id": "rw4-8", "edge": 4, "t": 16.248, "type": "window", "w": 1.807}, {"id": "rw5-0", "edge": 5, "t": 0.809, "type": "window", "w": 1.118}, {"id": "rw5-1", "edge": 5, "t": 2.008, "type": "window", "w": 1.118}]}, {"id": "r4o8752", "name": "Conference", "type": "meeting", "pts": [[4.476, 0], [10.026, 0], [10.026, 4.941], [4.476, 4.941]], "openings": [{"id": "o5d1x5j", "edge": 1, "t": 4.224, "type": "door"}]}, {"id": "r66tnt8", "name": "Lunch", "type": "kitchen", "pts": [[3.273, 4.941], [9.058, 4.941], [9.058, 9.219], [3.273, 9.219]], "openings": [{"id": "o782tac", "edge": 1, "t": 3.529, "type": "door"}, {"id": "o8waefw", "edge": 3, "t": 3.529, "type": "door"}]}, {"id": "r9vcn6k", "name": "Private Office", "type": "office", "pts": [[11.582, 5.048], [15.443, 5.048], [15.443, 9.219], [11.582, 9.219]], "openings": [{"id": "oaox0yb", "edge": 2, "t": 3.208, "type": "door"}]}, {"id": "rbam5zg", "name": "Private Office", "type": "office", "pts": [[15.566, 5.048], [19.422, 5.048], [19.422, 9.219], [15.566, 9.219]], "openings": [{"id": "ocm8ob1", "edge": 2, "t": 3.208, "type": "door"}]}],
  // 4080-106: read off the Suite 106 plan (6.8 pt/ft).
  "4080-106": [{"id": "r10vi3v", "name": "Suite 106", "type": "open", "shell": true, "pts": [[1.56, 0], [11.484, 0], [11.484, 4.814], [17.867, 10.453], [14.877, 13.443], [0, 13.443], [0, 5.02], [1.56, 5.02]], "openings": [{"id": "o-entry", "edge": 0, "t": 2.577, "type": "door"}, {"id": "rw3-0", "edge": 3, "t": 1.162, "type": "window", "w": 1.824}, {"id": "rw3-1", "edge": 3, "t": 3.066, "type": "window", "w": 1.824}, {"id": "rw4-0", "edge": 4, "t": 1.114, "type": "window", "w": 1.727}, {"id": "rw4-1", "edge": 4, "t": 2.921, "type": "window", "w": 1.727}, {"id": "rw4-2", "edge": 4, "t": 4.728, "type": "window", "w": 1.727}, {"id": "rw4-3", "edge": 4, "t": 6.535, "type": "window", "w": 1.727}, {"id": "rw4-4", "edge": 4, "t": 8.342, "type": "window", "w": 1.727}, {"id": "rw4-5", "edge": 4, "t": 10.149, "type": "window", "w": 1.727}, {"id": "rw4-6", "edge": 4, "t": 11.956, "type": "window", "w": 1.727}, {"id": "rw4-7", "edge": 4, "t": 13.763, "type": "window", "w": 1.727}]}, {"id": "r463gvl", "name": "Private Office", "type": "office", "pts": [[5.572, 0], [9.238, 0], [9.238, 4.272], [5.572, 4.272]], "openings": [{"id": "o5h15kg", "edge": 2, "t": 3.182, "type": "door"}]}, {"id": "r67y7n8", "name": "Supply", "type": "storage", "pts": [[9.323, 0], [11.484, 0], [11.484, 4.272], [9.323, 4.272]], "openings": [{"id": "o7jf24s", "edge": 2, "t": 1.614, "type": "door"}]}, {"id": "r80jdqv", "name": "Copy", "type": "storage", "pts": [[1.56, 0], [3.129, 0], [3.129, 5.02], [1.56, 5.02]], "openings": [{"id": "o95ni4l", "edge": 0, "t": 0.829, "type": "door"}, {"id": "oa89p1k", "edge": 1, "t": 4.258, "type": "door"}]}, {"id": "rbudins", "name": "Private Office", "type": "office", "pts": [[0, 5.02], [3.124, 5.02], [3.124, 8.485], [0, 8.485]], "openings": [{"id": "ocl8cqy", "edge": 1, "t": 2.779, "type": "door"}]}, {"id": "rdms69u", "name": "Private Office", "type": "office", "pts": [[0, 8.548], [3.124, 8.548], [3.124, 13.443], [0, 13.443]], "openings": [{"id": "oe3stxu", "edge": 1, "t": 0.717, "type": "door"}]}, {"id": "rfoz7bz", "name": "Private Office", "type": "office", "pts": [[3.124, 10.045], [6.387, 10.045], [6.387, 13.443], [3.124, 13.443]], "openings": [{"id": "ogdqvh4", "edge": 0, "t": 2.6, "type": "door"}]}, {"id": "rhv3zqq", "name": "Private Office", "type": "office", "pts": [[6.455, 10.045], [9.919, 10.045], [9.919, 13.443], [6.455, 13.443]], "openings": [{"id": "oi0hap8", "edge": 0, "t": 0.717, "type": "door"}]}, {"id": "rj7uz40", "name": "Private Office", "type": "office", "pts": [[9.987, 10.045], [13.452, 10.045], [14.877, 13.443], [9.987, 13.443]], "openings": [{"id": "okdyj7m", "edge": 0, "t": 0.672, "type": "door"}]}, {"id": "rlmb8ev", "name": "Private Office", "type": "office", "pts": [[14.133, 9.027], [15.258, 7.983], [17.867, 10.453], [14.877, 13.443], [13.452, 10.045]], "openings": [{"id": "omcufpv", "edge": 4, "t": 0.583, "type": "door"}]}],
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
