// Example technical-inspection checklist. The app uses src/data/tiChecklist.local.js instead
// when it exists (git-ignored), so each team can load its own competition's TI sheet.
// Copy this file to tiChecklist.local.js and replace the sections with your event's checks.
// Item ids are stored in Firestore (ti/{id}) — don't renumber items once your team starts marking them.
const s = (id, title, items) => ({ id, title, items: items.map((it, i) => ({ id: `${id}-${i + 1}`, ...it })) })

export const TI_TITLE = 'Example · Technical Inspection'

export const TI_SECTIONS = [
  s('gear', 'Driver equipment', [
    { rule: 'Helmet', text: 'Closed-face helmet to an approved standard, good condition.' },
    { rule: 'Driver suit', text: 'Fire-resistant one-piece suit covering neck to ankles and wrists.' },
    { rule: 'Fire extinguishers', text: 'Required number and rating present, in date.', tip: 'Check the inspection tags.' },
  ]),
  s('chassis', 'Chassis', [
    { rule: 'Main hoop', text: 'Single continuous closed-section steel tube, inclination within limits.' },
    { rule: 'Ground clearance', text: 'Minimum static ground clearance met with driver seated.' },
  ]),
  s('brake', 'Brake test', [
    { rule: 'Braking performance', text: 'Locks all four wheels and stops in a straight line.' },
  ]),
]

export const TI_ITEM_COUNT = TI_SECTIONS.reduce((n, sec) => n + sec.items.length, 0)
