// What the three ground vehicles are made of: which pieces they come apart into, where those go, and what is inside.
//   split    says for every small shape of the model which piece it belongs to; `c` is its middle, measured from the origin of its node
//   pieces   id: [node, name, text, way it goes (metres), when it starts (0 to 1), component it is part of, how far it leans over (radians)]
//   inside   things that are only built when somebody looks inside
// The four aircraft and the rocket launcher are in morevehicles.js and use the same form.
import { ALU, BOX, BRASS, COPPER, CREAM, DARKSTEEL, FRAME, FUEL, RED, RUBBER, SEAT, STEEL, WOOD, CLOTH, ball, both, bottle, box, cyl, group, instruments, jerrycan, radio, rbox, ring, roundOf, seat, tube } from './shapes.js';

const side = z => (z > 0 ? 'R' : 'L'), sides = f => Object.fromEntries([['R', 'right', 1], ['L', 'left', -1]].map(a => f(...a)));

// ---------- things several vehicles have ----------
export function extinguishers(b, at) { [-0.13, 0.13].forEach(z => bottle(b, [at[0], at[1] + 0.3, at[2] + z])); b.add(box(0.05, 0.4, 0.5), FRAME, [at[0] - 0.11, at[1] + 0.3, at[2]]); b.add(tube([[at[0], at[1] + 0.72, at[2] - 0.13], [at[0], at[1] + 0.8, at[2]], [at[0], at[1] + 0.72, at[2] + 0.13]], 0.012, 12), COPPER); }
export function steering(b, at, r = 0.2) { b.add(ring(r, 0.018, 'x', 8, 24), DARKSTEEL, at, [0, 0, 0.6]); [0, 2.1, 4.2].forEach(a => b.add(box(0.012, r, 0.03).translate(0, r / 2, 0), DARKSTEEL, at, [a, 0, 0.6])); b.add(cyl(0.022, 0.022, 0.5, 8, 'x'), STEEL, [at[0] + 0.2, at[1] - 0.15, at[2]], [0, 0, -0.6]); }
const pedals = (b, x, y, z) => [-0.12, 0, 0.12].forEach(o => { b.add(box(0.03, 0.12, 0.08), DARKSTEEL, [x, y + 0.12, z + o], [0, 0, 0.5]); b.add(cyl(0.01, 0.01, 0.16, 6), STEEL, [x + 0.05, y + 0.05, z + o], [0, 0, 0.6]); });
/** Axles with their differentials and the shaft that joins them. */
export function shafts(b, axles, y, half) {
  const a = Math.max(...axles), z = Math.min(...axles); b.add(cyl(0.05, 0.05, a - z, 14, 'x'), STEEL, [(a + z) / 2, y, 0]);
  axles.forEach(x => { b.add(cyl(0.055, 0.055, half * 2, 14, 'z'), STEEL, [x, y, 0]); b.add(ball(0.2, 18), BOX, [x, y, 0]); b.add(cyl(0.13, 0.13, 0.42, 16, 'x'), BOX, [x, y, 0]); [-0.24, 0.24].forEach(o => b.add(ring(0.075, 0.022, 'x', 6, 14), DARKSTEEL, [x + o, y, 0])); both(s => { b.add(cyl(0.11, 0.11, 0.12, 14, 'z'), DARKSTEEL, [x, y, s * (half - 0.06)]); b.add(ring(0.075, 0.02, 'z', 6, 14), DARKSTEEL, [x, y, s * 0.3]); }); });
}
/** A crate with wooden boards and rope handles. */
const crate = (b, at, [w, h, d]) => { const g = group(b, at); g.add(rbox(w, h, d, 0.015), WOOD, [0, h / 2, 0]); [-0.38, 0.38].forEach(x => g.add(box(0.05, h + 0.02, d + 0.03), { ...WOOD, color: 0x57401f }, [x * w, h / 2, 0])); both(s => g.add(tube([[-w / 2 - 0.01, h * 0.6, s * 0.08], [-w / 2 - 0.05, h * 0.5, s * 0.04], [-w / 2 - 0.05, h * 0.5, -s * 0.04]], 0.012, 8), CREAM)); };

const wheelText = 'Steel wheel with a large tyre. It can run flat for some distance.';
export const KITS = {
  MBT: {
    pack: [-6.9, 1.05, 0],
    split(node, c, tag) {
      if (node === 'running') return `${tag || 'wheels'}${side(c.z)}`;
      if (node === 'turret') return c.x < -2.15 ? 'rack' : c.y > 0.8 && c.x > -0.9 && c.x < 0.12 && c.z > 0.05 && c.z < 1.1 ? 'cupola' : c.y > 0.78 && c.x > 0.5 && c.z > 0.1 && c.z < 0.62 ? 'sight' : 'turret';
      if (node !== 'hull') return node; if (Math.abs(c.z) > 1.8) return `skirt${side(c.z)}`; if (c.x > 2.15 && Math.abs(c.z) < 1.1 && c.y > 1.75 - 0.4353 * (c.x - 2.03)) return 'armour'; return 'hull';
    },
    pieces: {
      hull: ['hull', 'Hull', 'The welded steel body. Driver in front, fighting compartment in the middle, engine at the back.', [0, 0.9, 0], 0.2],
      turret: ['turret', 'Turret', 'Turns all the way round on a ring of steel balls and carries the gun and three of the crew.', [0, 2.7, 0], 0.1],
      gun: ['gun', 'Main gun', 'A smooth barrel in a sleeve that keeps it straight when one side gets warm in the sun.', [2.3, 2.7, 0], 0],
      cupola: ['turret', 'Commander’s hatch', 'Eight glass blocks let the commander look all round without opening the lid.', [-0.1, 3.8, 0.3], 0],
      sight: ['turret', 'Gunner’s sight', 'Day and heat camera with a laser that measures the distance.', [0.5, 3.6, 0.3], 0],
      rack: ['turret', 'Stowage rack', 'A steel basket behind the turret for bedrolls, water and fuel cans.', [-2.3, 2.7, 0], 0],
      hatch: ['hatch', 'Driver’s hatch', 'The lid over the driver. The three glass blocks before it are used when it is shut.', [0.2, 1.9, 0], 0],
      deckL: ['deckL', 'Engine deck, right door', 'Slats let the hot air out and keep stones out.', [0, 2.1, 1.1], 0], deckR: ['deckR', 'Engine deck, left door', 'Slats let the hot air out and keep stones out.', [0, 2.1, -1.1], 0],
      armour: ['hull', 'Front armour tiles', 'Extra tiles on the sloped front. A damaged one is unbolted and replaced in the field.', [1.4, 1.8, 0], 0],
      ...sides((k, n, s) => [`skirt${k}`, ['hull', `Side skirt, ${n}`, 'Hinged plates that cover the track and keep the dust down.', [0, -1.26, s * 3.1], 0, null, s * 1.5]]),
      ...sides((k, n, s) => [`track${k}`, ['running', `Track, ${n}`, '112 steel links with rubber pads. It spreads the weight, so the tank does not sink in.', [0, 0, s * 1.95], 0.2, 'running']]),
      ...sides((k, n, s) => [`wheels${k}`, ['running', `Wheels, ${n}`, 'Seven road wheels carry the tank. The toothed one at the back drives the track.', [0, 0, s * 0.85], 0.35, 'running']]),
    },
    inside(add) {
      add('driver', 'hull', 'Driver’s seat', 'The driver lies back in the nose and steers with a yoke and three pedals.', { to: [6.3, 0], z: 0 }, b => { seat(b, [1.15, 0.6, 0], 0, { h: 0.2 }); instruments(b, [1.95, 1.28, 0], 0, 0.62, 2); steering(b, [1.62, 1.16, 0], 0.17); pedals(b, 2.0, 0.6, 0); b.add(rbox(1.25, 0.03, 0.72), FRAME, [1.45, 0.58, 0]); });
      add('fueltanks', 'hull', 'Fuel tanks', 'Two tanks beside the driver. Together they hold enough for a long day of driving.', { to: [6.2, 0], z: -2.7 }, b => both(s => { b.add(rbox(1.15, 0.72, 0.42, 0.06), FUEL, [1.5, 1.05, s * 0.83]); [-0.35, 0, 0.35].forEach(x => b.add(rbox(0.04, 0.75, 0.45, 0.02), DARKSTEEL, [1.5 + x, 1.05, s * 0.83])); b.add(cyl(0.07, 0.07, 0.06, 14), BRASS, [1.25, 1.44, s * 0.83]); b.add(tube([[0.95, 0.8, s * 0.83], [0.6, 0.72, s * 0.8], [-0.8, 0.7, s * 0.78]], 0.02, 20), COPPER); }));
      add('basket', 'turret', 'Turret basket', 'The floor that turns with the turret, with the seats of gunner, commander and loader.', { by: [0, 2.3, 0] }, b => {
        b.add(cyl(0.93, 0.93, 0.03, 36), FRAME, [0, -1.12, 0]); [0.93, 0.98].forEach((r, i) => b.add(ring(r, 0.025, 'y', 6, 40), DARKSTEEL, [0, i ? -0.1 : -1.1, 0])); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; b.add(cyl(0.017, 0.017, 1.0, 6), FRAME, [Math.cos(a) * 0.94, -0.6, Math.sin(a) * 0.94]); }
        seat(b, [0.2, -1.1, 0.5]); seat(b, [-0.55, -1.1, 0.42], 0, { h: 0.62 }); seat(b, [-0.35, -1.1, -0.55], 0.5); instruments(b, [0.72, -0.42, 0.52], 0, 0.36, 1);
      });
      add('breech', 'turret', 'Gun breech', 'The back end of the gun. The block slides down, a round goes in, and two cylinders catch the kick.', { by: [1.95, 2.7, 0] }, b => { b.add(rbox(0.52, 0.4, 0.42, 0.04), STEEL, [0.92, 0.4, 0]); b.add(rbox(0.14, 0.46, 0.3, 0.02), DARKSTEEL, [0.74, 0.38, 0]); b.add(cyl(0.12, 0.14, 0.7, 20, 'x'), STEEL, [1.5, 0.42, 0]); both(s => { b.add(cyl(0.055, 0.055, 0.95, 14, 'x'), ALU, [1.15, 0.58, s * 0.19]); b.add(cyl(0.07, 0.07, 0.1, 14, 'x'), BRASS, [0.7, 0.58, s * 0.19]); b.add(box(0.75, 0.3, 0.02), FRAME, [0.35, 0.36, s * 0.27]); }); b.add(cyl(0.02, 0.02, 0.3, 8, 'z'), RED, [0.72, 0.64, 0.12]); });
      add('ammo', 'turret', 'Ammunition rack', 'Eighteen rounds at the back of the turret, behind a steel door that shuts by itself.', { by: [-1.35, 2.7, 0] }, b => { [0.22, 0.5].forEach((y, r) => { for (let i = 0; i < 9; i++) roundOf(b, [-2.05, y, (i - 4) * 0.215], 0.82, 0.062, r ? { ...STEEL, color: 0x7d2f22 } : undefined); }); [-0.3, 0.3].forEach(x => { b.add(box(0.03, 0.56, 0.03), FRAME, [-2.05 + x, 0.36, 0]); [0.12, 0.36, 0.62].forEach(y => b.add(box(0.03, 0.03, 2.0), FRAME, [-2.05 + x, y, 0])); both(s => b.add(box(0.03, 0.52, 0.03), FRAME, [-2.05 + x, 0.36, s * 0.99])); }); });
      add('computer', 'turret', 'Radio and computer', 'Talks to the other tanks and works out where to aim while the tank is moving.', { to: [6.2, 0], z: 1.7 }, b => { radio(b, [-0.75, 0.42, -0.85], Math.PI / 2, [0.34, 0.3, 0.5]); radio(b, [-0.15, 0.4, -0.88], Math.PI / 2, [0.3, 0.24, 0.44]); b.add(tube([[-0.5, 0.35, -0.85], [-0.42, 0.24, -0.8], [-0.35, 0.35, -0.85]], 0.014, 12), DARKSTEEL); });
      add('torsion', 'hull', 'Torsion bars', 'Steel bars across the floor. Each one twists when its wheel goes over a bump: that is the whole suspension.', { by: [0, 0.02, 0] }, b => { for (let i = 0; i < 7; i++) both(s => { const x = 2.45 - i * 0.82 + s * 0.07; b.add(cyl(0.032, 0.032, 2.1, 10, 'z'), ALU, [x + 0.42, 0.62, 0]); b.add(rbox(0.5, 0.09, 0.07, 0.03), DARKSTEEL, [x + 0.22 - s * 0.07, 0.6, s * 1.09], [0, 0, 0.18]); }); }, 'running');
      add('bottles', 'hull', 'Fire extinguishers', 'Go off by themselves within a blink when sensors see a flame.', { to: [6.2, 0], z: 2.9 }, b => extinguishers(b, [-0.95, 0.62, 0.75]));
    },
  },

  APC: {
    pack: [6.7, 1.05, 0],
    split(node, c, tag) {
      if (node === 'running') return `wheel${side(c.z)}${1 + [2.6, 1.3, -1.1, -2.4].reduce((b, x, i, a) => (Math.abs(x - c.x) < Math.abs(a[b] - c.x) ? i : b), 0)}`;
      if (node !== 'hull') return node; if (c.x < -3.93 && Math.abs(c.z) < 0.85) return 'ramp'; if (Math.abs(c.z) > 1.19 && c.x < 3.3) return `side${side(c.z)}`; if (c.y > 2.045 && c.x > -1.75 && c.x < 2) return 'hatches'; return 'hull';
    },
    pieces: {
      hull: ['hull', 'Hull', 'A closed steel box. Its sides are sloped, so that what hits them glances off.', [0, 0.95, 0], 0.2],
      turret: ['turret', 'Weapon station', 'Is aimed from inside with a screen and a handle, so nobody has to look out of the roof.', [0, 2.5, 0], 0],
      hatches: ['hull', 'Roof hatches', 'Lids for the crew and the soldiers. They are a second way out.', [0, 1.9, 0], 0],
      ramp: ['hull', 'Rear door', 'The soldiers get in and out here, protected by the whole vehicle.', [-1.3, 0.95, 0], 0],
      ...sides((k, n, s) => [`side${k}`, ['hull', `Side armour, ${n}`, 'Bolted plates and boxes. They can be changed for thicker ones.', [0, 0.95, s * 1.7], 0]]),
      ...Object.fromEntries([1, 2, 3, 4].flatMap(i => [['R', 'right', 1], ['L', 'left', -1]].map(([k, n, s]) => [`wheel${k}${i}`, ['running', `Wheel ${i}, ${n}`, `${wheelText} The strut above it holds gas and oil, and works as spring and damper.`, [0, 0, s * (1.45 + 0.12 * i)], 0.08 * i, 'running']]))),
    },
    inside(add) {
      add('driver', 'hull', 'Driver’s place', 'Beside the engine. The driver looks out through three glass blocks or a camera.', { to: [-5.9, 0], z: 2.4 }, b => { seat(b, [1.6, 0.68, 0.72]); steering(b, [2.08, 1.35, 0.72], 0.18); instruments(b, [2.42, 1.42, 0.72], 0, 0.5, 2); pedals(b, 2.45, 0.68, 0.72); b.add(rbox(1.2, 0.03, 0.6), FRAME, [1.95, 0.66, 0.72]); });
      add('gunner', 'hull', 'Gunner’s place', 'A screen and a handle move the weapon on the roof.', { to: [-5.9, 0], z: -2.4 }, b => { seat(b, [0.2, 0.68, 0.45]); instruments(b, [0.85, 1.35, 0.45], 0, 0.52, 1); b.add(cyl(0.025, 0.025, 0.4, 8), DARKSTEEL, [0.62, 1.05, 0.45]); b.add(rbox(0.05, 0.12, 0.05), RED, [0.62, 1.28, 0.45]); radio(b, [0.75, 0.98, -0.75], 0, [0.34, 0.5, 0.42]); });
      add('troops', 'hull', 'Seats for eight', 'They hang from the walls, not from the floor, so a blast from below does not reach the back.', { to: [-6.4, 0], z: 0 }, b => { for (let i = 0; i < 4; i++) both(s => { const x = -0.75 - i * 0.72, g = group(b, [x, 0.72, s * 0.84], s * Math.PI / 2); g.add(rbox(0.42, 0.07, 0.46, 0.03), SEAT, [0.1, 0.36, 0]); g.add(rbox(0.07, 0.62, 0.44, 0.03), SEAT, [-0.13, 0.72, 0]); g.add(rbox(0.07, 0.16, 0.26, 0.03), SEAT, [-0.13, 1.1, 0]); both(k => { g.add(cyl(0.012, 0.012, 1.15, 6), FRAME, [-0.18, 0.72, k * 0.2]); g.add(box(0.012, 0.5, 0.035), RED, [-0.09, 0.75, k * 0.09], [0, 0, 0]); }); }); });
      add('ammo', 'hull', 'Ammunition boxes', 'Belts for the weapon on the roof. The next box is hung in from below.', { to: [-8.1, 0], z: -2.4 }, b => { for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) { b.add(rbox(0.34, 0.24, 0.17, 0.015), { ...BOX, color: 0x56612f }, [-0.25 - i * 0.37, 0.86 + k * 0.26, -0.9]); b.add(box(0.1, 0.02, 0.05), DARKSTEEL, [-0.25 - i * 0.37, 0.99 + k * 0.26, -0.9]); } });
      add('shafts', 'hull', 'Drive shafts', 'One long shaft and four axles bring the power of the engine to all eight wheels.', { by: [0, 0, 0] }, b => shafts(b, [2.6, 1.3, -1.1, -2.4], 0.62, 1.12), 'running');
      add('fueltanks', 'hull', 'Fuel tanks', 'Low between the axles, outside the crew compartment.', { to: [-8.1, 0], z: 2.4 }, b => both(s => { b.add(rbox(1.5, 0.3, 0.5, 0.06), FUEL, [0.1, 0.84, s * 0.62]); [-0.5, 0, 0.5].forEach(x => b.add(rbox(0.04, 0.33, 0.53, 0.02), DARKSTEEL, [0.1 + x, 0.84, s * 0.62])); b.add(cyl(0.06, 0.06, 0.06, 12), BRASS, [0.55, 1.02, s * 0.62]); }));
      add('bottles', 'hull', 'Fire extinguishers', 'Go off by themselves within a blink when sensors see a flame.', { to: [-8.2, 0], z: 0 }, b => extinguishers(b, [-3.5, 0.72, 0.1]));
    },
  },

  TRK: {
    pack: [7.4, 1.0, 0],
    split(node, c, tag) {
      if (node === 'running') return c.y > 1.4 ? 'spare' : `wheel${side(c.z)}${c.x > 0.6 ? 1 : 2}`;
      if (node !== 'hull') return node; if (c.y < 1.16 && c.x < 4.7) return 'hull'; if (c.x > 3.0) return 'bonnet'; if (c.x > 1.32 || (c.x > 1.2 && c.y > 1.9)) return 'cab'; if (c.y > 1.9) return 'cover'; return 'bed';
    },
    pieces: {
      hull: ['hull', 'Chassis', 'Two steel rails from bumper to tail. Everything else is bolted onto them.', [0, 0.55, 0], 0.3],
      cab: ['hull', 'Cab', 'Seats for two behind a flat windscreen that is easy to replace.', [0, 2.2, 0], 0], bonnet: ['hull', 'Bonnet', 'Tips forward, so the engine can be reached from the ground.', [1.5, 1.5, 0], 0],
      bed: ['hull', 'Loading bed', 'Its sides fold down to load from three directions.', [-0.8, 1.25, 0], 0.1], cover: ['hull', 'Canvas cover', 'Canvas over five steel hoops. It comes off in a few minutes.', [-0.8, 3.0, 0], 0],
      spare: ['running', 'Spare wheel', 'Behind the cab, with a small crane to let it down.', [0, 1.4, 2.4], 0, 'running'],
      ...Object.fromEntries([1, 2].flatMap(i => [['R', 'right', 1], ['L', 'left', -1]].map(([k, n, s]) => [`wheel${k}${i}`, ['running', `${i === 1 ? 'Front' : 'Rear'} wheel, ${n}`, `${wheelText} The leaf springs beside it take up the bumps.`, [0, 0, s * 1.5], 0.15, 'running']]))),
    },
    inside(add) {
      add('seats', 'hull', 'Seats and steering', 'For the driver and one more. The steering wheel sits flat, as in every truck.', { by: [0, 0.95, 0] }, b => { both(s => seat(b, [1.75, 1.3, s * 0.52], 0, { h: 0.42 })); steering(b, [2.42, 2.12, 0.52], 0.23); b.add(rbox(1.5, 0.04, 1.9), FRAME, [2.1, 1.28, 0]); instruments(b, [2.74, 2.02, 0.3], 0, 1.1, 3); pedals(b, 2.7, 1.32, 0.52); });
      add('cargo', 'hull', 'Load', 'Crates, water and fuel for the troops in front.', { by: [-0.8, 2.0, 0] }, b => { crate(b, [-2.6, 1.28, -0.45], [1.1, 0.6, 0.8]); crate(b, [-2.6, 1.28, 0.55], [1.0, 0.5, 0.7]); crate(b, [-2.55, 1.88, -0.4], [0.8, 0.42, 0.6]); crate(b, [-1.2, 1.28, 0.1], [1.2, 0.7, 1.3]); for (let i = 0; i < 4; i++) jerrycan(b, [0.1, 1.5, -0.6 + i * 0.4], [0, Math.PI / 2, 0]); b.add(box(0.05, 0.01, 1.34), CLOTH, [-1.35, 2.0, 0.1]); });
      add('shafts', 'hull', 'Axles and drive shaft', 'The shaft takes the power to the rear axle. The front axle is only switched on off the road.', { by: [0, 0, 0] }, b => shafts(b, [3.3, -2.1], 0.62, 0.92), 'running');
      add('airtanks', 'hull', 'Air tanks for the brakes', 'Pressed air works the brakes. Without pressure the brakes shut, so a leak stops the truck.', { by: [0, 0.55, -2.0] }, b => { [0.2, -0.45].forEach(x => { b.add(cyl(0.15, 0.15, 0.55, 18, 'x'), ALU, [x, 0.8, -0.78]); [-0.275, 0.275].forEach(o => b.add(ball(0.15, 14).scale(0.4, 1, 1), ALU, [x + o, 0.8, -0.78])); b.add(ring(0.153, 0.01, 'x', 5, 18), DARKSTEEL, [x, 0.8, -0.78]); }); b.add(tube([[0.45, 0.8, -0.78], [0.7, 0.86, -0.7], [1.2, 0.9, -0.5]], 0.014, 14), COPPER); });
    },
  },
};
