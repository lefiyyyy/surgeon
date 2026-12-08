import { mulberry32, hashString, todayKey, shuffle } from '../core/util.js';

const healthyTorso = { lungL: 'ok', lungR: 'ok', stomach: 'ok', liver: 'ok', kidneyL: 'ok', kidneyR: 'ok' };

export const WARDS = [
  { id: 0, name: 'General Ward', sub: 'Day shift · learn the ropes', need: 0, color: '#5fe0b7', music: 'op' },
  { id: 1, name: 'Emergency Room', sub: 'Afternoon chaos · weird cases', need: 7, color: '#ffcc4d', music: 'op' },
  { id: 2, name: 'Night Shift', sub: 'Lights out · out-of-this-world', need: 16, color: '#b28bff', music: 'night' },
];

export const LEVELS = [
  // ------------------------------------------------ WARD 0
  {
    id: 'a1', ward: 0, title: 'Orientation Day', proc: 'Heart Swap',
    patient: { name: 'Gary Gutsworth', age: 44, kind: 'human', traits: { skin: 0xf2c29b, hair: 'bowl', hairColor: 0x6b3a1f, mustache: true, voice: 120 }, complaint: 'Ate three chili dogs on a dare. His heart filed a formal complaint.' },
    lids: ['chest'], ribs: false,
    organs: { heart: 'old', ...healthyTorso }, cooler: ['heart'],
    tools: ['scalpel', 'hammer', 'syringe'], props: [['mug', 'tray']],
    objectives: [{ t: 'swap', slot: 'heart' }],
    par: 150, bleedMul: 0.3, minBlood: 30, tutorial: 'basic', camera: 'torso',
  },
  {
    id: 'a2', ward: 0, title: 'Rib Tickler', proc: 'Heart Swap + Ribs',
    patient: { name: '"Big" Tony Two-Hearts', age: 52, kind: 'human', traits: { skin: 0xe0a47a, hair: 'none', hairColor: 0x2a1a10, tattoo: 'MOM', voice: 95 }, complaint: 'Laughed so hard at a joke his heart quit. The joke was about him.' },
    lids: ['chest'], ribs: true,
    organs: { heart: 'old', ...healthyTorso }, cooler: ['heart'],
    tools: ['scalpel', 'hammer', 'saw', 'syringe', 'stapler'], props: [['duck', 'tray']],
    objectives: [{ t: 'swap', slot: 'heart' }],
    par: 170, bleedMul: 0.75, camera: 'torso',
  },
  {
    id: 'a3', ward: 0, title: 'Breathe Easy', proc: 'Double Lung Transplant',
    patient: { name: 'Coach Kevin Puffington', age: 58, kind: 'human', traits: { skin: 0xc68650, hair: 'mohawk', hairColor: 0xd8d8d8, voice: 110 }, complaint: 'Smoked a pack a day since the Bronze Age. Lungs now double as chimneys.' },
    lids: ['chest'], ribs: true,
    organs: { heart: 'ok', lungL: 'old', lungR: 'old', stomach: 'ok', liver: 'ok', kidneyL: 'ok', kidneyR: 'ok' }, cooler: ['lung', 'lung'],
    tools: ['scalpel', 'hammer', 'saw', 'syringe', 'syringe', 'stapler'], props: [['mug', 'tray']],
    objectives: [{ t: 'swap', slot: 'lungL' }, { t: 'swap', slot: 'lungR' }],
    par: 240, bleedMul: 0.8, camera: 'torso',
  },
  {
    id: 'a4', ward: 0, title: 'Kidney Kerfuffle', proc: 'Kidney Swap + Stones',
    patient: { name: 'Grandma Gloria', age: 81, kind: 'human', traits: { skin: 0xf5d0b5, hair: 'bun', hairColor: 0xe8e8f0, glasses: true, voice: 230 }, complaint: 'Passed a kidney stone once. Now she\'s running a whole quarry.' },
    lids: ['belly'], ribs: false,
    organs: { heart: 'ok', lungL: 'ok', lungR: 'ok', stomach: 'ok', liver: 'ok', kidneyL: 'old', kidneyR: 'ok' }, cooler: ['kidney'],
    stones: 3,
    tools: ['scalpel', 'hammer', 'syringe', 'stapler'], props: [['donut', 'tray']],
    objectives: [{ t: 'swap', slot: 'kidneyL' }, { t: 'stones', count: 3 }],
    par: 220, bleedMul: 0.85, camera: 'torso',
  },
  // ------------------------------------------------ WARD 1
  {
    id: 'b1', ward: 1, title: 'What\'s In There?', proc: 'Foreign Object Removal',
    patient: { name: 'Dave "The Vacuum" Delgado', age: 33, kind: 'human', traits: { skin: 0x8d5a3b, hair: 'curly', hairColor: 0x1a1008, voice: 130 }, complaint: 'Bet his friends he could swallow his whole desk drawer. He was disturbingly close.' },
    lids: ['belly'], sealed: [], ribs: false,
    organs: { heart: 'ok', ...healthyTorso }, cooler: [],
    foreign: ['duck', 'keys', 'phone', 'dice', 'car'],
    tools: ['scalpel', 'hammer', 'syringe', 'stapler'], props: [['mug', 'tray']],
    objectives: [{ t: 'foreign', count: 5 }],
    complications: [{ at: 45, type: 'hiccup', dur: 16 }],
    par: 190, bleedMul: 0.9, camera: 'torso',
  },
  {
    id: 'b2', ward: 1, title: 'Mind Over Matter', proc: 'Brain Transplant',
    patient: { name: 'Professor Noggin', age: 67, kind: 'human', traits: { skin: 0xf2c29b, hair: 'swoop', hairColor: 0xf0f0f0, glasses: true, voice: 150 }, complaint: 'Thought too hard about the meaning of life. Brain overheated and blue-screened.' },
    lids: ['skull'], sealed: ['chest', 'belly'], ribs: false,
    organs: { brain: 'old' }, cooler: ['brain'],
    tools: ['saw', 'scalpel', 'hammer', 'syringe', 'stapler'],
    objectives: [{ t: 'swap', slot: 'brain' }],
    par: 200, bleedMul: 0.9, camera: 'head',
  },
  {
    id: 'b3', ward: 1, title: 'Eye Spy', proc: 'Double Eye Swap',
    patient: { name: 'Sharpshooter Sally', age: 29, kind: 'human', traits: { skin: 0xe0a47a, hair: 'bowl', hairColor: 0x3a2418, voice: 210 }, complaint: 'Entered a staring contest with the sun. The sun won. Twice.' },
    lids: [], sealed: ['chest', 'belly'], ribs: false, eyeOp: true,
    organs: { eyeL: 'old', eyeR: 'old' }, cooler: ['eye', 'eye'],
    tools: ['scalpel', 'syringe', 'stapler', 'hammer'],
    objectives: [{ t: 'swap', slot: 'eyeL' }, { t: 'swap', slot: 'eyeR' }],
    par: 160, bleedMul: 0.9, camera: 'head',
  },
  {
    id: 'b4', ward: 1, title: 'Gut Feeling', proc: 'Stomach + Liver Swap',
    patient: { name: 'Chef Ramon Rissotto', age: 47, kind: 'human', traits: { skin: 0xc68650, hair: 'swoop', hairColor: 0x2a1a10, mustache: true, voice: 115 }, complaint: 'Taste-tested his own "experimental" casserole. The casserole tasted back.' },
    lids: ['belly'], ribs: false,
    organs: { heart: 'ok', lungL: 'ok', lungR: 'ok', stomach: 'old', liver: 'old', kidneyL: 'ok', kidneyR: 'ok' }, cooler: ['stomach', 'liver'],
    tools: ['scalpel', 'hammer', 'syringe', 'syringeBlue', 'syringeBlue', 'stapler'], props: [['banana', 'tray']],
    objectives: [{ t: 'swap', slot: 'stomach' }, { t: 'swap', slot: 'liver' }],
    complications: [{ at: 35, type: 'wake', rate: 5 }],
    par: 260, bleedMul: 0.95, camera: 'torso',
  },
  // ------------------------------------------------ WARD 2
  {
    id: 'c1', ward: 2, title: 'Bug Hunt', proc: 'Alien De-Worming + Heart',
    patient: { name: 'Zorp of Glorp-7', age: 312, kind: 'alien', traits: { voice: 260, noBrows: true }, complaint: 'Ate a space burrito from a gas giant food truck. Something in there is still alive.' },
    lids: ['chest', 'belly'], ribs: true,
    organs: { aheart: 'old', lungL: 'ok', lungR: 'ok', stomach: 'ok', liver: 'ok', kidneyL: 'ok', kidneyR: 'ok' }, cooler: ['aheart'],
    parasites: 5,
    tools: ['scalpel', 'hammer', 'saw', 'syringe', 'syringe', 'stapler'],
    objectives: [{ t: 'parasites', count: 5 }, { t: 'swap', slot: 'aheart' }],
    modifiers: { night: true },
    par: 300, bleedMul: 0.9, camera: 'torso',
  },
  {
    id: 'c2', ward: 2, title: 'Turn It Off & On', proc: 'Robot Core Replacement',
    patient: { name: 'Unit B-0B', age: 3, kind: 'robot', traits: { voice: 90 }, complaint: 'Downloaded a free screensaver. Now runs on spite and dial-up.' },
    lids: ['plate'], ribs: false,
    organs: { core: 'old', gearL: 'old', gearR: 'old' }, cooler: ['core', 'gear', 'gear'],
    tools: ['drill', 'hammer', 'defib', 'syringe', 'stapler', 'scalpel'],
    objectives: [{ t: 'swap', slot: 'core' }, { t: 'swap', slot: 'gearL' }, { t: 'swap', slot: 'gearR' }],
    complications: [{ at: 70, type: 'arrest' }],
    modifiers: { night: true },
    par: 280, bleedMul: 0.8, camera: 'torso',
  },
  {
    id: 'c3', ward: 2, title: 'Heartbreak Hotel', proc: 'Heart + Double Lung',
    patient: { name: 'Valentina Crush', age: 38, kind: 'human', traits: { skin: 0x5e3b28, hair: 'curly', hairColor: 0x1a1008, voice: 200 }, complaint: 'Got dumped by singing telegram. Her heart AND lungs walked out in protest.' },
    lids: ['chest'], ribs: true,
    organs: { heart: 'old', lungL: 'old', lungR: 'old', stomach: 'ok', liver: 'ok', kidneyL: 'ok', kidneyR: 'ok' }, cooler: ['heart', 'lung', 'lung'],
    tools: ['scalpel', 'hammer', 'saw', 'syringe', 'syringe', 'stapler', 'defib'],
    objectives: [{ t: 'swap', slot: 'heart' }, { t: 'swap', slot: 'lungL' }, { t: 'swap', slot: 'lungR' }],
    complications: [{ at: 55, type: 'blackout', dur: 8 }, { at: 140, type: 'arrest' }],
    modifiers: { night: true },
    par: 380, bleedMul: 0.9, camera: 'torso',
  },
  {
    id: 'c4', ward: 2, title: 'The Chief\'s Exam', proc: 'Everything. At Once.',
    patient: { name: 'Sir Reginald Fumbleton III', age: 72, kind: 'human', traits: { skin: 0xf5d0b5, hair: 'swoop', hairColor: 0xc9c9c9, mustache: true, glasses: true, voice: 105 }, complaint: 'Swallowed his breakfast, his alarm clock and his dignity. Also: bad heart, worse kidney.' },
    lids: ['chest', 'belly'], ribs: true,
    organs: { heart: 'old', lungL: 'ok', lungR: 'ok', stomach: 'ok', liver: 'ok', kidneyL: 'ok', kidneyR: 'old' }, cooler: ['heart', 'kidney'],
    foreign: ['banana', 'clock', 'donut'],
    tools: ['scalpel', 'hammer', 'saw', 'syringe', 'syringe', 'syringeBlue', 'stapler', 'defib'],
    objectives: [{ t: 'swap', slot: 'heart' }, { t: 'swap', slot: 'kidneyR' }, { t: 'foreign', count: 3 }],
    complications: [{ at: 40, type: 'wake', rate: 4 }, { at: 95, type: 'blackout', dur: 7 }, { at: 160, type: 'hiccup', dur: 12 }, { at: 220, type: 'bleed', n: 3 }],
    modifiers: { night: true },
    par: 480, bleedMul: 0.95, camera: 'torso',
  },
];

export const MODIFIERS = {
  lowGravity: { name: 'Moon Surgery', desc: 'Low gravity. Everything floats.', icon: '🌙' },
  slippery: { name: 'Butter Gloves', desc: 'Weaker grip, more slips.', icon: '🧈' },
  jitters: { name: 'Triple Espresso', desc: 'Your hands will not stop shaking.', icon: '☕' },
  night: { name: 'Lights Out', desc: 'Dim lights and long shadows.', icon: '🔦' },
  bouncy: { name: 'Bouncy Organs', desc: 'Organs bounce like rubber balls.', icon: '🏀' },
  bigHands: { name: 'Oven Mitts', desc: 'Your hands are enormous.', icon: '🧤' },
  bloody: { name: 'Leaky Patient', desc: 'Vitals drain 50% faster.', icon: '💧' },
  mirror: { name: 'Mirror Mode', desc: 'Left is right. Right is wrong.', icon: '🪞' },
  fastTools: { name: 'Turbo Tools', desc: 'Saws and drills cut faster.', icon: '⚡' },
};

const FIRST = ['Barry', 'Penny', 'Hank', 'Lola', 'Kirk', 'Gus', 'Rita', 'Ollie', 'Stan', 'Mabel', 'Vic', 'Doris', 'Ned', 'Tilly', 'Rex', 'Wanda', 'Bert', 'Ginny'];
const LAST = ['Bloomworth', 'Pancreasi', 'Heartley', 'Lungren', 'Kidneyson', 'Gallagher', 'Ribbons', 'Organza', 'Stitchley', 'Marrow', 'Veinberg', 'Duodenum', 'Spleenwood', 'Tummyton', 'Clotz', 'Ventricle'];
const SKINS = [0xf2c29b, 0xe0a47a, 0xc68650, 0x8d5a3b, 0x5e3b28, 0xf5d0b5];
const HAIRS = ['bowl', 'none', 'mohawk', 'curly', 'bun', 'swoop'];
const HAIRC = [0x2a1a10, 0x6b3a1f, 0xd8a040, 0xb3322a, 0xe8e8f0, 0x1a1008, 0x5f3fd8];
const COMPLAINTS = [
  'Tried to high-five a ceiling fan.', 'Sneezed so hard something came loose.', 'Lost a bet with a goose.', 'Gargled with hot sauce for a challenge video.',
  'Fell asleep on a trampoline factory tour.', 'Insists it\'s "just a little tummy ache."', 'Thought the vending machine owed him money.', 'Did a cartwheel at a wedding. Badly.',
];

export function randomPatient(rng = Math.random) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  return {
    name: `${pick(FIRST)} ${pick(LAST)}`, age: 18 + Math.floor(rng() * 70), kind: 'human',
    traits: { skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIRC), mustache: rng() < 0.25, glasses: rng() < 0.25, voice: 100 + Math.floor(rng() * 140) },
    complaint: pick(COMPLAINTS),
  };
}

// ER Rush: quick, pre-opened procedures
export function rushPatient(n, rng = Math.random) {
  const tpl = ['heart', 'kidney', 'lung', 'foreign', 'stones', 'worms', 'booster', 'stomach'];
  const pickT = tpl[Math.floor(rng() * Math.min(tpl.length, 3 + n))];
  const p = randomPatient(rng);
  const base = { open: true, patient: p, lids: [], sealed: [], ribs: false, organs: { heart: 'ok', ...healthyTorso }, cooler: [], foreign: [], stones: 0, parasites: 0, bleedMul: 0.9 + n * 0.05, complications: [] };
  if (pickT === 'heart') return { ...base, proc: 'Quick Heart Swap', organs: { ...base.organs, heart: 'old' }, cooler: ['heart'], objectives: [{ t: 'swap', slot: 'heart' }] };
  if (pickT === 'kidney') { const s = rng() < 0.5 ? 'kidneyL' : 'kidneyR'; return { ...base, proc: 'Quick Kidney Swap', organs: { ...base.organs, [s]: 'old' }, cooler: ['kidney'], objectives: [{ t: 'swap', slot: s }] }; }
  if (pickT === 'lung') { const s = rng() < 0.5 ? 'lungL' : 'lungR'; return { ...base, proc: 'Quick Lung Swap', organs: { ...base.organs, [s]: 'old' }, cooler: ['lung'], objectives: [{ t: 'swap', slot: s }] }; }
  if (pickT === 'stomach') return { ...base, proc: 'Quick Stomach Swap', organs: { ...base.organs, stomach: 'old' }, cooler: ['stomach'], objectives: [{ t: 'swap', slot: 'stomach' }] };
  if (pickT === 'foreign') return { ...base, proc: 'Junk Removal', foreign: shuffle(['duck', 'keys', 'dice', 'car', 'donut', 'clock'], rng).slice(0, 3), objectives: [{ t: 'foreign', count: 3 }] };
  if (pickT === 'stones') return { ...base, proc: 'Stone Picking', stones: 3, objectives: [{ t: 'stones', count: 3 }] };
  if (pickT === 'worms') return { ...base, proc: 'Worm Eviction', patient: { ...p, name: `${p.name.split(' ')[0]} of Glorp`, kind: 'alien', traits: { voice: 260, noBrows: true } }, parasites: 3, objectives: [{ t: 'parasites', count: 3 }] };
  return { ...base, proc: 'Booster Shot', objectives: [{ t: 'inject', kind2: 'syringe', count: 1, text: 'Inject a Booster Shot' }], startBlood: 45 };
}

export function rushLevelDef() {
  return {
    id: 'rush', ward: -1, title: 'ER Rush', proc: 'Endless', camera: 'torso', par: 9999,
    tools: ['scalpel', 'hammer', 'syringe', 'syringe', 'stapler'],
    ...rushPatient(0),
  };
}

export function dailyChallenge(date = todayKey()) {
  const rng = mulberry32(hashString('bfmd-' + date));
  const lv = LEVELS[1 + Math.floor(rng() * (LEVELS.length - 1))];
  const keys = Object.keys(MODIFIERS).filter((k) => k !== 'night');
  const mods = shuffle(keys, rng).slice(0, 2);
  const modifiers = {}; for (const m of mods) modifiers[m] = true;
  const patient = { ...randomPatient(rng), kind: lv.patient.kind };
  if (lv.patient.kind !== 'human') patient.traits = lv.patient.traits;
  return { ...lv, id: 'daily', dailyOf: lv.id, title: `Daily: ${lv.title}`, patient: { ...patient, complaint: lv.patient.complaint }, modifiers: { ...(lv.modifiers || {}), ...modifiers }, mods, complications: lv.complications, tutorial: null, date };
}

export function levelIndex(id) { return LEVELS.findIndex((l) => l.id === id); }
