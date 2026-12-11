// SUITE WALLS (owner, 12/2026: "the walls dont match exactly to the floorplan").
// A test-fit never moves a wall, so a suite's rooms are ONE thing, kept here:
// laid over every layout served for the suite, a saved one included, so a
// layout saved before a wall was corrected shows the corrected walls.
// 4080-208 is read off the architect's plan ("Eight Neshaminy Suite
// 208_4,342 sf.pdf", 2020 relocation): Lunch's chamfered corner, Storage's
// V-shaped back, the 14'x13' office + entry vestibule, the corridor wall
// with the second entrance. Building 8 suites 218, 301, 105, 106, 103 and 300 (12/2026)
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
  // 4080-103: the Suite 103 sheet, read at 45 degrees (5.75 pt/ft), with the two rooms up the ramp.
  "4080-103": [{"id": "r1f67b2", "name": "Suite 103", "type": "open", "shell": true, "pts": [[0, 0], [9.365, -9.346], [17.648, -1.062], [12.963, 3.623], [13.835, 4.506], [17.016, 4.506], [20.938, 8.428], [20.938, 12.404], [21.389, 12.404], [21.389, 20.493], [0, 20.493]], "openings": [{"id": "o-entry", "edge": 4, "t": 1.166, "type": "door"}, {"id": "rw0-0", "edge": 0, "t": 1.125, "type": "window", "w": 1.75}, {"id": "rw0-1", "edge": 0, "t": 2.955, "type": "window", "w": 1.75}, {"id": "rw0-2", "edge": 0, "t": 4.785, "type": "window", "w": 1.75}, {"id": "rw0-3", "edge": 0, "t": 6.615, "type": "window", "w": 1.75}, {"id": "rw0-4", "edge": 0, "t": 8.445, "type": "window", "w": 1.75}, {"id": "rw0-5", "edge": 0, "t": 10.276, "type": "window", "w": 1.75}, {"id": "rw0-6", "edge": 0, "t": 12.106, "type": "window", "w": 1.75}, {"id": "rw8-0", "edge": 8, "t": 1.169, "type": "window", "w": 1.837}, {"id": "rw8-1", "edge": 8, "t": 3.086, "type": "window", "w": 1.837}, {"id": "rw8-2", "edge": 8, "t": 5.003, "type": "window", "w": 1.837}, {"id": "rw8-3", "edge": 8, "t": 6.92, "type": "window", "w": 1.837}, {"id": "rw9-0", "edge": 9, "t": 1.163, "type": "window", "w": 1.826}, {"id": "rw9-1", "edge": 9, "t": 3.069, "type": "window", "w": 1.826}, {"id": "rw9-2", "edge": 9, "t": 4.976, "type": "window", "w": 1.826}, {"id": "rw9-3", "edge": 9, "t": 6.882, "type": "window", "w": 1.826}, {"id": "rw9-4", "edge": 9, "t": 8.788, "type": "window", "w": 1.826}, {"id": "rw9-5", "edge": 9, "t": 10.694, "type": "window", "w": 1.826}, {"id": "rw9-6", "edge": 9, "t": 12.601, "type": "window", "w": 1.826}, {"id": "rw9-7", "edge": 9, "t": 14.507, "type": "window", "w": 1.826}, {"id": "rw9-8", "edge": 9, "t": 16.413, "type": "window", "w": 1.826}, {"id": "rw9-9", "edge": 9, "t": 18.32, "type": "window", "w": 1.826}, {"id": "rw9-10", "edge": 9, "t": 20.226, "type": "window", "w": 1.826}, {"id": "rw10-0", "edge": 10, "t": 1.214, "type": "window", "w": 1.927}, {"id": "rw10-1", "edge": 10, "t": 3.221, "type": "window", "w": 1.927}, {"id": "rw10-2", "edge": 10, "t": 5.228, "type": "window", "w": 1.927}, {"id": "rw10-3", "edge": 10, "t": 7.236, "type": "window", "w": 1.927}, {"id": "rw10-4", "edge": 10, "t": 9.243, "type": "window", "w": 1.927}, {"id": "rw10-5", "edge": 10, "t": 11.25, "type": "window", "w": 1.927}, {"id": "rw10-6", "edge": 10, "t": 13.257, "type": "window", "w": 1.927}, {"id": "rw10-7", "edge": 10, "t": 15.265, "type": "window", "w": 1.927}, {"id": "rw10-8", "edge": 10, "t": 17.272, "type": "window", "w": 1.927}, {"id": "rw10-9", "edge": 10, "t": 19.279, "type": "window", "w": 1.927}]}, {"id": "r6kvbj7", "name": "Storage", "type": "storage", "pts": [[0, 0], [1.643, 0], [1.643, 8.269], [0, 8.269]], "openings": [{"id": "o7ag1vn", "edge": 1, "t": 2.014, "type": "door"}]}, {"id": "r8yprqn", "name": "Team Room", "type": "meeting", "pts": [[1.643, 0], [7.686, 0], [7.686, 11.344], [0, 11.344], [0, 8.269], [1.643, 8.269]], "openings": [{"id": "o9d94hl", "edge": 2, "t": 0.636, "type": "door"}]}, {"id": "raks2nx", "name": "Private Office", "type": "office", "pts": [[0, 11.344], [5.248, 11.344], [5.248, 17.175], [0, 17.175]], "openings": [{"id": "obfig9m", "edge": 1, "t": 1.219, "type": "door"}]}, {"id": "rcwpa8o", "name": "Hall", "type": "open", "pts": [[5.248, 11.344], [7.686, 11.344], [7.686, 15.744], [5.248, 15.744]], "openings": [{"id": "odbce3q", "edge": 2, "t": 0.636, "type": "door"}]}, {"id": "re9btvo", "name": "Private Office", "type": "office", "pts": [[0, 17.175], [3.181, 17.175], [3.181, 20.493], [0, 20.493]], "openings": [{"id": "oft06eo", "edge": 1, "t": 0.583, "type": "door"}]}, {"id": "rga697p", "name": "Restrooms", "type": "storage", "pts": [[7.686, 6.096], [14.736, 6.096], [14.736, 16.062], [7.686, 16.062]], "openings": [{"id": "ohyyv0t", "edge": 2, "t": 0.795, "type": "door"}]}, {"id": "riqm6yf", "name": "File Room", "type": "storage", "pts": [[7.686, 2.014], [9.754, 2.014], [9.754, 6.096], [7.686, 6.096]], "openings": [{"id": "ojxcjn0", "edge": 0, "t": 0.954, "type": "door"}]}, {"id": "rkzq59q", "name": "Break Room", "type": "kitchen", "pts": [[9.754, 2.014], [11.344, 2.014], [13.835, 4.506], [13.835, 6.096], [9.754, 6.096]], "openings": [{"id": "ol8vo1w", "edge": 2, "t": 0.795, "type": "door"}]}, {"id": "rm5two0", "name": "Exit Ramp", "type": "storage", "pts": [[19.825, 16.751], [21.389, 16.751], [21.389, 20.493], [19.825, 20.493]], "openings": [{"id": "onvfpee", "edge": 0, "t": 0.795, "type": "door"}]}, {"id": "ro45xxk", "name": "Conference", "type": "meeting", "pts": [[5.166, -5.148], [9.365, -9.346], [14.95, -3.761], [10.751, 0.437]], "openings": [{"id": "opyps2v", "edge": 3, "t": 1.802, "type": "door"}]}, {"id": "rqbhnel", "name": "Private Office", "type": "office", "pts": [[10.751, 0.437], [14.95, -3.761], [17.648, -1.062], [13.45, 3.136]], "openings": [{"id": "ors60zi", "edge": 3, "t": 2.014, "type": "door"}]}, {"id": "rssmwey", "name": "Ramp", "type": "open", "wall": "none", "pts": [[0, 0], [5.166, -5.148], [13.45, 3.136], [12.963, 3.623], [11.344, 2.014], [9.701, 2.014], [7.686, 0]], "openings": []}],
  // 4080-300: the Floor Three sheet (1 in = 24 ft), read at 45 degrees; the unshaded area.
  "4080-300": [{"id": "r1vooqn", "name": "Suite 300", "type": "open", "shell": true, "pts": [[0, 59.527], [5.131, 59.487], [16.561, 48.148], [16.561, 18.369], [20.091, 14.774], [15.206, 9.889], [20.091, 5.004], [15.091, 0.004], [8.136, 6.958], [7.315, 7], [7.315, 10.048], [3.515, 10.048], [3.515, 13.36], [7.925, 13.36], [7.925, 22.139], [5.588, 22.139], [5.588, 39.207], [5.687, 41.392], [1.34, 45.738], [3.556, 47.945], [3.556, 52.923], [2.845, 52.923], [2.845, 56.175], [0, 56.175]], "openings": [{"id": "o-entry", "edge": 12, "t": 2.438, "type": "door"}, {"id": "rw0-0", "edge": 0, "t": 0.995, "type": "window", "w": 1.49}, {"id": "rw0-1", "edge": 0, "t": 2.566, "type": "window", "w": 1.49}, {"id": "rw0-2", "edge": 0, "t": 4.136, "type": "window", "w": 1.49}, {"id": "rw1-0", "edge": 1, "t": 1.19, "type": "window", "w": 1.88}, {"id": "rw1-1", "edge": 1, "t": 3.15, "type": "window", "w": 1.88}, {"id": "rw1-2", "edge": 1, "t": 5.11, "type": "window", "w": 1.88}, {"id": "rw1-3", "edge": 1, "t": 7.07, "type": "window", "w": 1.88}, {"id": "rw1-4", "edge": 1, "t": 9.03, "type": "window", "w": 1.88}, {"id": "rw1-5", "edge": 1, "t": 10.99, "type": "window", "w": 1.88}, {"id": "rw1-6", "edge": 1, "t": 12.95, "type": "window", "w": 1.88}, {"id": "rw1-7", "edge": 1, "t": 14.91, "type": "window", "w": 1.88}, {"id": "rw2-0", "edge": 2, "t": 1.189, "type": "window", "w": 1.877}, {"id": "rw2-1", "edge": 2, "t": 3.146, "type": "window", "w": 1.877}, {"id": "rw2-2", "edge": 2, "t": 5.103, "type": "window", "w": 1.877}, {"id": "rw2-3", "edge": 2, "t": 7.06, "type": "window", "w": 1.877}, {"id": "rw2-4", "edge": 2, "t": 9.018, "type": "window", "w": 1.877}, {"id": "rw2-5", "edge": 2, "t": 10.975, "type": "window", "w": 1.877}, {"id": "rw2-6", "edge": 2, "t": 12.932, "type": "window", "w": 1.877}, {"id": "rw2-7", "edge": 2, "t": 14.89, "type": "window", "w": 1.877}, {"id": "rw2-8", "edge": 2, "t": 16.847, "type": "window", "w": 1.877}, {"id": "rw2-9", "edge": 2, "t": 18.804, "type": "window", "w": 1.877}, {"id": "rw2-10", "edge": 2, "t": 20.761, "type": "window", "w": 1.877}, {"id": "rw2-11", "edge": 2, "t": 22.719, "type": "window", "w": 1.877}, {"id": "rw2-12", "edge": 2, "t": 24.676, "type": "window", "w": 1.877}, {"id": "rw2-13", "edge": 2, "t": 26.633, "type": "window", "w": 1.877}, {"id": "rw2-14", "edge": 2, "t": 28.59, "type": "window", "w": 1.877}, {"id": "rw3-0", "edge": 3, "t": 0.98, "type": "window", "w": 1.459}, {"id": "rw3-1", "edge": 3, "t": 2.519, "type": "window", "w": 1.459}, {"id": "rw3-2", "edge": 3, "t": 4.059, "type": "window", "w": 1.459}, {"id": "rw4-0", "edge": 4, "t": 1.021, "type": "window", "w": 1.542}, {"id": "rw4-1", "edge": 4, "t": 2.643, "type": "window", "w": 1.542}, {"id": "rw4-2", "edge": 4, "t": 4.265, "type": "window", "w": 1.542}, {"id": "rw4-3", "edge": 4, "t": 5.887, "type": "window", "w": 1.542}, {"id": "rw5-0", "edge": 5, "t": 1.021, "type": "window", "w": 1.542}, {"id": "rw5-1", "edge": 5, "t": 2.643, "type": "window", "w": 1.542}, {"id": "rw5-2", "edge": 5, "t": 4.265, "type": "window", "w": 1.542}, {"id": "rw5-3", "edge": 5, "t": 5.887, "type": "window", "w": 1.542}, {"id": "rw6-0", "edge": 6, "t": 1.041, "type": "window", "w": 1.583}, {"id": "rw6-1", "edge": 6, "t": 2.704, "type": "window", "w": 1.583}, {"id": "rw6-2", "edge": 6, "t": 4.367, "type": "window", "w": 1.583}, {"id": "rw6-3", "edge": 6, "t": 6.03, "type": "window", "w": 1.583}]}, {"id": "r9qmkw6", "name": "Private Office", "type": "office", "pts": [[0, 56.175], [4.064, 56.175], [4.064, 59.507], [0, 59.507]], "openings": [{"id": "oa97mss", "edge": 0, "t": 3.556, "type": "door"}]}, {"id": "rb2l6oz", "name": "Multi-Purpose Room", "type": "meeting", "pts": [[1.34, 45.738], [5.687, 41.392], [10.356, 46.062], [6.01, 50.408]], "openings": [{"id": "oc8xtjp", "edge": 1, "t": 4.115, "type": "door"}]}, {"id": "rddtgm0", "name": "Private Office", "type": "office", "pts": [[13.442, 43.708], [16.561, 43.708], [16.561, 47.417], [13.442, 47.417]], "openings": [{"id": "oeep5ei", "edge": 3, "t": 3.18, "type": "door"}]}, {"id": "rfl7a3f", "name": "Team Room", "type": "meeting", "pts": [[5.588, 28.438], [9.652, 28.438], [9.652, 25.796], [16.561, 25.796], [16.561, 32.705], [10.871, 32.705], [10.871, 39.207], [5.588, 39.207]], "openings": [{"id": "ogvox2x", "edge": 2, "t": 5.639, "type": "door"}, {"id": "oh55o3g", "edge": 2, "t": 0.61, "type": "door"}, {"id": "oiczp4r", "edge": 6, "t": 3.962, "type": "door"}]}, {"id": "rjkh7ve", "name": "Private Office", "type": "office", "pts": [[5.588, 25.796], [9.652, 25.796], [9.652, 28.438], [5.588, 28.438]], "openings": [{"id": "okkapos", "edge": 0, "t": 3.353, "type": "door"}]}, {"id": "rlsj45x", "name": "Work Room", "type": "storage", "pts": [[5.588, 22.139], [7.925, 22.139], [7.925, 24.374], [5.588, 24.374]], "openings": [{"id": "omtbexm", "edge": 1, "t": 1.118, "type": "door"}]}, {"id": "rnx3vn6", "name": "Private Office", "type": "office", "pts": [[3.515, 10.048], [7.315, 10.048], [7.315, 13.36], [3.515, 13.36]], "openings": [{"id": "ooz61hk", "edge": 1, "t": 2.642, "type": "door"}]}, {"id": "rpivoof", "name": "Private Office", "type": "office", "pts": [[10.981, 9.904], [13.043, 7.842], [15.098, 9.896], [13.036, 11.958]], "openings": [{"id": "oq75ujk", "edge": 2, "t": 2.51, "type": "door"}]}, {"id": "rr5tdzs", "name": "Private Office", "type": "office", "pts": [[13.086, 7.799], [15.529, 5.356], [17.634, 7.461], [15.191, 9.904]], "openings": [{"id": "osglm5m", "edge": 0, "t": 2.916, "type": "door"}]}, {"id": "rtdig5w", "name": "Private Office", "type": "office", "pts": [[12.634, 2.461], [15.091, 0.004], [17.023, 1.936], [14.566, 4.393]], "openings": [{"id": "ouv1wf0", "edge": 3, "t": 1.768, "type": "door"}]}, {"id": "rvj64e0", "name": "Private Office", "type": "office", "pts": [[14.566, 4.393], [17.023, 1.936], [20.091, 5.004], [17.634, 7.461]], "openings": [{"id": "owswrju", "edge": 3, "t": 3.708, "type": "door"}]}, {"id": "rxc2e16", "name": "Private Office", "type": "office", "pts": [[13.331, 13.014], [15.831, 10.514], [17.885, 12.569], [15.385, 15.069]], "openings": [{"id": "oy7pm0j", "edge": 3, "t": 2.215, "type": "door"}]}, {"id": "rztqisj", "name": "Private Office", "type": "office", "pts": [[14.76, 15.795], [17.936, 12.619], [20.091, 14.774], [16.916, 17.95]], "openings": [{"id": "o10jy4us", "edge": 3, "t": 2.489, "type": "door"}]}],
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
