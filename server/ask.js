// "Ask RATHA" for the Unity app: answers a technician's question about a vehicle from its live AI assessment and the
// maintenance procedures. The same answers as the C# backend (backend/Ratha.Server/Copilot.cs): change both together.
import { FAULT_BY_ID, SENSOR_BY_ID } from '../shared/catalog.js';
import { PROC_BY_ID } from '../shared/procedures.js';

const pct = v => `${Math.round(v * 100)}%`;
const signed = v => (v >= 0 ? '+' : '-') + Math.abs(v).toFixed(1);
const nameOf = v => FAULT_BY_ID[v.top].name;
const furthest = (a, n) => Object.entries(a.meanZ).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, n).map(([s, z]) => `${SENSOR_BY_ID[s].name} ${signed(z)}`).join(', ');
const procedureOf = a => (a.faulty && PROC_BY_ID[FAULT_BY_ID[a.top].proc]) || null;

/** The live state as text, for Claude. `v` is a vehicle as Fleet.detail() returns it. */
export function facts(fleet, v) {
  const a = v.assessment, p = procedureOf(a), note = (s, k, label) => (s[k] ? ` [${label}: ${s[k]}]` : '');
  return [
    `Fleet: ${fleet.vehicles.length} vehicles, readiness ${pct(fleet.readiness)}. Not fully capable: ${fleet.vehicles.filter(x => x.status !== 'FMC').map(x => `${x.name} (${x.status}, ${nameOf(x)})`).join(', ')}.`,
    `Selected vehicle: ${v.name}, type ${v.type}, ${v.hours} engine hours, status ${v.status}, health ${pct(v.hi)}, anomaly score ${a.anomaly.score.toFixed(1)} times the alarm threshold.`,
    `Fault probabilities: ${Object.entries(a.probs).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([f, q]) => `${FAULT_BY_ID[f].name} ${pct(q)}`).join(', ')}.`,
    a.rul && `Remaining useful life: ${Math.round(a.rul.mean)} h, 90% band ${Math.round(a.rul.lo)} to ${Math.round(a.rul.hi)} h.`,
    `Sensors furthest from normal (standard deviations): ${furthest(a, 5)}.`,
    p && `Matching procedure ${p.id}, ${p.title}, ${p.mins} min:`,
    ...(p ? p.steps.map((s, i) => `${i + 1}. ${s.t}${note(s, 'warn', 'WARNING')}${note(s, 'caution', 'CAUTION')}${note(s, 'spec', 'Spec')}`) : []),
  ].filter(Boolean).join('\n');
}

/** Answers the usual questions (why, how to fix, how long, is it safe, which vehicle) without any outside service. */
export function compose(question, fleet, v) {
  const a = v.assessment, q = question.toLowerCase(), has = (...words) => words.some(w => q.includes(w)), say = answer => ({ answer, source: 'offline' });
  const p = procedureOf(a), fault = FAULT_BY_ID[a.top], life = r => Math.round(r.mean);

  if (has('which vehicle', 'worst', 'priority', 'first', 'fleet')) {
    const bad = fleet.vehicles.filter(x => x.status !== 'FMC').sort((x, y) => x.hi - y.hi).slice(0, 3);
    if (!bad.length) return say(`All ${fleet.vehicles.length} vehicles are fully mission capable.`);
    return say(`Fleet readiness is ${pct(fleet.readiness)}. Start with ${bad[0].name}: ${nameOf(bad[0])}, health ${pct(bad[0].hi)}${bad[0].rul ? `, about ${life(bad[0].rul)} h of life left` : ''}.`
      + (bad.length > 1 ? ` Then ${bad.slice(1).map(x => `${x.name} (${nameOf(x)})`).join(' and ')}.` : ''));
  }
  if (!a.faulty) return say(`${v.name} is ${v.status} with health ${pct(v.hi)}. The AI sees no developing fault. Furthest from normal: ${furthest(a, 2)} standard deviations.`);
  if (has('how long', 'life', 'rul', 'when', 'last'))
    return say(a.rul ? `The AI expects about ${life(a.rul)} engine hours before ${fault.name} becomes a functional failure (90% band ${Math.round(a.rul.lo)} to ${Math.round(a.rul.hi)} h).` : 'No remaining-life estimate is available.');
  if (p && has('safe', 'warning', 'danger', 'careful', 'caution')) {
    const notes = p.steps.flatMap(s => [s.warn, s.caution]).filter(Boolean).slice(0, 3);
    return say(notes.length ? `Before ${p.id}: ${notes.join(' ')}` : `Procedure ${p.id} lists no special hazards. Follow the general safety procedure P-SAFE-00 first.`);
  }
  if (p && has('how do', 'how to', 'fix', 'repair', 'replace', 'steps', 'procedure'))
    return say(`Use ${p.id}, ${p.title} (${p.mins} min). ${p.steps.slice(0, 4).map((s, i) => `${i + 1}. ${s.t}`).join(' ')} Open the maintenance bay for the full guided procedure.`);
  return say(`${v.name} is ${v.status}. The AI is ${pct(a.topProb)} sure of ${fault.name}. The strongest evidence is ${furthest(a, 3)} standard deviations from normal.`
    + (a.rul ? ` About ${life(a.rul)} engine hours of life remain.` : '') + (fault.proc ? ` Repair with ${fault.proc}.` : ''));
}
