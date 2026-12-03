// The inspector: v7's look (crumbs, head, sections, matrix, Any chord grid), reading and writing the
// real moments. Buttons carry data-act; onAct dispatches them.
import { BUILTIN_TIMBRES } from '../../../src/core/timbres';
import { S, $, esc, num, plural, mod, clamp, change, momentById, keyAtT, pName, chordName, parsePick, roman, feel, triadAt, steps7, tonicPc, NEXT, MOODS, moodOfKey, keyName, spell, singlePart, ownerAt, stretchOf, hasTempo, beatSec, barSec, songEnd, CHORD_ROW, symbolOf, ascii, pretty, tonicName } from './state';
import type { ChordPick, Sel } from './state';
import { blockLabel, regionLabel, timeLabel } from './board';
import * as M from './music';
import { hear } from './sound';

const panel = () => $('panel');
/** The way back up: the selection's parents (the head below names the selection itself). */
const crumbs = (items: [string, string, string?][]) => (items.length < 2 ? '' : `<nav class="crumbs" aria-label="Selection">${items.slice(0, -1).map(([l, act, ds]) => `<button data-act="${act}" ${ds ?? ''}>${l}</button><span aria-hidden="true">/</span>`).join('')}</nav>`);
const head = (kind: string, title: string, kv: [string, string][], tag = '') => `<div class="ph"><div class="kind">${kind}${tag ? `<span>${tag}</span>` : ''}</div><div class="title">${title}</div><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
const sec = (title: string, body: string, small = '') => `<section class="sec"><h3>${title}<i></i>${small ? `<small>${small}</small>` : ''}</h3>${body}</section>`;
const seg = (act: string, opts: [any, string][], cur: any, ds = '') => `<div class="seg">${opts.map(([v, l]) => `<button data-act="${act}" data-v="${esc(v)}" ${ds} aria-pressed="${String(v) === String(cur)}">${l}</button>`).join('')}</div>`;
const rng = (act: string, label: string, min: number, max: number, step: number, val: number, ds = '') => {
  const id = 'r-' + act.replace(/\W/g, '-');
  return `<div class="row"><label for="${id}">${label}</label><div class="ctl"><input type="range" id="${id}" data-act="${act}" ${ds} min="${min}" max="${max}" step="${step}" value="${val}"><input class="exact" id="${id}-x" data-exact="${act}" ${ds} value="${num(val)}" aria-label="${label}, exact value" spellcheck="false"></div></div>`;
};
const stepper = (act: string, label: string, ds = '') => `<div class="stepper"><button data-act="${act}" data-v="-1" ${ds} aria-label="Fewer">−</button><span>${label}</span><button data-act="${act}" data-v="1" ${ds} aria-label="More">+</button></div>`;
const LEGEND = '<div class="legend"><span><i class="sq f-home"></i>Home · at rest</span><span><i class="sq f-away"></i>Away · moving off</span><span><i class="sq f-pull"></i>Pull · wants home</span></div>';
const at = (t: number) => (hasTempo() ? `bar ${timeLabel(t)}` : `${num(t, 2)} s`);
const jsonBlock = (m: any) => `<pre class="kvjson">${esc(JSON.stringify(m, null, 1))}</pre>`;
const diags = (id: string) => S.compiled.diagnostics.filter((d) => d.momentId === id).map((d) => `<p class="diag">${esc(d.message)}</p>`).join('');

let lastKey = '';
export function renderPanel() {
  const keep = document.activeElement?.id;
  const key = JSON.stringify(S.sel);
  const scroll = panel().scrollTop;
  const s = S.sel;
  let h = '';
  try {
    if (!s) h = panelSong();
    else if (s.kind === 'channel') h = panelChannel(s.part);
    else if (s.kind === 'note') h = panelNote(s);
    else if (s.kind === 'moment') h = panelMoment(s.id, s.note);
    else if (s.kind === 'span') h = panelSpan(s.a, s.b);
    else if (s.kind === 'block') h = panelBeat(s as any);
  } catch (e) {
    h = `<p class="err">Panel error: ${esc(String(e))}</p>` + panelSong();
    console.error(e);
  }
  panel().innerHTML = h;
  panel().scrollTop = key === lastKey ? scroll : 0;
  lastKey = key;
  if (keep && document.getElementById(keep) && panel().contains(document.getElementById(keep))) document.getElementById(keep)!.focus();
}

// ----------------------------------------------------------------------------- song
function panelSong() {
  const p = S.piece, k = p.key;
  let h = crumbs([['Song', 'sel.song']]);
  h += head('Song', `<input class="title-in" id="ti-song" data-change="song.title" value="${esc(p.meta.title)}" aria-label="Title" spellcheck="false">`, [
    ['Key', esc(keyName(k))], ['Tempo', hasTempo() ? `${p.view.gridBpm} bpm · ${p.view.meter ?? 4}/4` : 'none · seconds'],
    ['Length', `${hasTempo() ? plural(Math.round(songEnd() / barSec()), 'bar') + ' · ' : ''}${num(songEnd(), 1)} s`],
    ['Channels', S.model.channels.map((c) => esc(c.name)).join(', ') || '—'], ['Moments', String(p.moments.length)],
  ]);
  const mood = moodOfKey(k);
  h += sec('Mood', `<div class="modes">${MOODS.map((m) => `<button class="mrow" data-act="song.mood" data-v="${m.scale}" aria-pressed="${m.id === mood}"><i class="led"></i><b>${m.name}</b><span>${m.mode}</span></button>`).join('')}</div>`, 'the key at 0:00');
  const tp = tonicPc(k);
  h += sec('Key note', `<div class="keys">${Array.from({ length: 12 }, (_, i) => `<button class="${[1, 3, 6, 8, 10].includes(i) ? 'bk' : ''}" data-act="song.tonic" data-v="${i}" aria-pressed="${i === tp}">${pretty(tonicName(i, k.scale))}</button>`).join('')}</div>`, 'melodies follow');
  h += `<div class="acts"><button class="btn" data-act="key.add">+ Key change at ${at(S.t)}</button></div>`;
  h += sec('Tempo', (hasTempo() ? rng('song.bpm', 'Tempo', 40, 180, 1, p.view.gridBpm!) : '') + seg('song.tempo', [['on', 'Bars and beats'], ['off', 'No tempo · seconds']], hasTempo() ? 'on' : 'off'), hasTempo() ? 'the grid; moments stay in seconds' : 'free time');
  const bars = hasTempo() ? Math.round(songEnd() / barSec()) : 0;
  h += sec('Length', `<div class="stepper"><button data-act="song.len" data-v="-1">−</button><input class="exact" id="song-len" data-exact="song.lenx" value="${hasTempo() ? bars : num(songEnd(), 1)}" aria-label="Length"><span>${hasTempo() ? 'bars' : 's'} · ${num(songEnd(), 1)} s</span><button data-act="song.len" data-v="1">+</button></div>`, 'the song’s own setting');
  h += sec('Song file', `<div class="acts"><button class="btn" data-act="file.copy">Copy song</button><button class="btn" data-act="file.load">Load song…</button><button class="btn" data-act="file.save">Save file</button></div><p class="note">A real .algorhythms.json piece: it opens in the app. Drop a file on the page to open it.</p>`);
  const diag = S.compiled.diagnostics.filter((d) => d.level !== 'info');
  if (diag.length) h += sec('Compiler says', diag.slice(0, 8).map((d) => `<p class="diag">${esc(d.message)}</p>`).join(''), String(diag.length));
  return h;
}

// ----------------------------------------------------------------------------- channel
const timbreNames = () => [...new Set([...Object.keys(BUILTIN_TIMBRES), ...Object.keys(S.piece.timbres ?? {})])];
function panelChannel(part: string) {
  const ch = S.model.channels.find((c) => c.part === part);
  if (!ch) return panelSong();
  const vs = ch.voices.map((i) => S.piece.voices[i]);
  const v0 = vs[0];
  const ds = `data-part="${esc(part)}"`;
  let h = crumbs([['Song', 'sel.song'], [esc(ch.name), 'noop']]);
  const own = S.model.strips.find((s) => s.id === part);
  const follows = S.model.strips.find((s) => s.id === 'song')?.follows.includes(part);
  h += head('Channel', `<input class="title-in" id="ti-ch" data-change="ch.name" ${ds} value="${esc(ch.name)}" aria-label="Channel name" spellcheck="false">`, [
    ['Lines', String(vs.length)], ['Sound', esc(v0.timbre)], ['Range', `${pName(v0.range[0], S.piece.key)}–${pName(v0.range[1], S.piece.key)}`],
    ['Chords', ch.drum ? 'drums: fixed pitches' : own ? 'its own strip' : follows ? 'the Song strip' : 'melodies only'],
  ], ch.drum ? 'DRUMS' : '');
  h += sec('Lines', stepper('ch.lines', plural(vs.length, 'line'), ds) + `<p class="note">The pool of lines this channel can sound at once; a chord's Lines picks how many sound.</p>`);
  h += sec('Sound', `<select class="mini wide" data-change="ch.timbre" ${ds} id="ch-timbre">${timbreNames().map((t) => `<option ${t === v0.timbre ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`);
  h += `<div class="acts"><button class="btn" data-act="snd.add" ${ds}>+ Sound change at ${at(S.t)}</button></div>`;
  h += sec('Mix', rng('ch.gain', 'Level', 0, 3, 0.05, v0.gain, ds) + rng('ch.pan', 'Pan', -1, 1, 0.05, typeof v0.pan === 'number' ? v0.pan : 0, ds) + rng('ch.reverb', 'Reverb', 0, 1, 0.02, v0.sends?.reverb ?? S.piece.mix.sends?.reverb ?? 0.2, ds));
  if (!ch.drum) {
    h += sec('Range', rng('ch.lo', 'Lowest', 20, 100, 1, v0.range[0], ds) + rng('ch.hi', 'Highest', 30, 110, 1, v0.range[1], ds), `${pName(v0.range[0], S.piece.key)} – ${pName(v0.range[1], S.piece.key)}`);
    h += sec('Chords from', seg('ch.own', [['song', 'Song strip'], ['own', 'Own chords'], ['none', 'None']], own ? 'own' : follows ? 'song' : 'none', ds), 'own: a strip of its own');
  }
  h += `<div class="acts"><button class="btn" data-act="ch.draw" ${ds}>Draw a melody here <kbd>D</kbd></button><button class="btn warn" data-act="ch.remove" ${ds}>Remove channel</button></div>`;
  return h;
}

// ----------------------------------------------------------------------------- note
function panelNote(s: Extract<Sel, { kind: 'note' }>) {
  const m = momentById(s.id) as any;
  if (!m) return panelSong();
  const v = S.piece.voices[s.voice];
  const part = v.part ?? '';
  const ch = S.model.channels.find((c) => c.part === part);
  const key = keyAtT(s.t);
  const [a, b] = stretchOf(s.voice, s.id, s.t);
  const p = S.compiled.voices[s.voice].segments.length ? (M.tuneNotes.length, pitchNow(s.voice, s.t)) : null;
  const li = (ch?.voices.indexOf(s.voice) ?? 0) + 1;
  let h = crumbs([['Song', 'sel.song'], [esc(ch?.name ?? 'Lines'), 'sel.channel', `data-part="${esc(part)}"`], [p !== null ? pName(p, key) : 'note', 'noop']]);
  const h0 = S.compiled.harmony ? harmonyLabel(s.t) : '—';
  h += head('Note', p !== null ? pName(p, key) : '—', [['Line', `${esc(ch?.name ?? '')} · L${li}`], ['Owned by', `${m.type} · ${at(m.at)}`], ['Stretch', `${num(a, 2)} → ${num(b, 2)} s`], ['Chord', h0]], m.followsTune ? 'COPY' : '');
  if (m.type === 'tune') {
    const notes = M.tuneNotes(m);
    const i = notes.findIndex((n) => s.t >= n.t0 - 1e-6 && s.t < n.t1);
    if (i >= 0) h += noteEditor(m, i);
  } else if (m.type === 'chord') {
    h += sec('This line', `<div class="acts"><button class="btn warn" data-act="note.fewer" data-id="${m.id}" title="The chord plays with one line fewer; this line merges away">One line fewer <kbd>⌫</kbd></button></div><p class="note">A chord's lines merge where they meet, like the engine does: one line fewer folds this one into its neighbour.</p>`);
  }
  h += `<div class="acts"><button class="btn" data-act="sel.moment" data-id="${m.id}">Edit the ${m.type === 'tune' ? 'melody' : m.type}</button></div>`;
  h += atMoment(m.at);
  return h;
}
function pitchNow(voice: number, t: number) {
  const segs = S.compiled.voices[voice];
  const i = segs.segments.findIndex((x) => x.t0 <= t && t <= x.t1);
  if (i < 0) return null;
  const sg = segs.segments[i];
  const u = sg.t1 > sg.t0 ? (t - sg.t0) / (sg.t1 - sg.t0) : 1;
  return u > 0.98 ? sg.p1 : u < 0.02 ? sg.p0 : sg.p0 + (sg.p1 - sg.p0) * u;
}
function harmonyLabel(t: number) {
  const h = S.compiled.harmony?.filter((x) => x.t <= t + 1e-6).pop();
  return h ? esc(pretty(h.label)) : '—';
}
/** Everything at a moment's time: the moments there, and the notes sounding. */
function atMoment(t: number) {
  const here = S.piece.moments.filter((x) => Math.abs(x.at - t) < 1e-3);
  const chips = here.map((x) => `<button class="nchip" data-act="sel.moment" data-id="${x.id}" title="${esc(x.type)}">${esc(x.type === 'tune' ? 'melody' : x.type)}${(x as any).target?.part ? ' · ' + esc((x as any).target.part) : ''}</button>`).join('');
  const rows = S.model.channels.map((c) => {
    const ps = c.voices.map((i) => pitchNow(i, t + 0.6)).filter((x) => x !== null) as number[];
    return ps.length ? `<div class="lr"><span>${esc(c.name)}</span><div class="note">${[...new Set(ps.map((x) => pName(x, keyAtT(t))))].join(' ')}</div></div>` : '';
  }).join('');
  return sec(`At ${at(t)}`, `<div class="nchips">${chips}</div><div class="lines-list">${rows || '<p class="note">Nothing sounds here.</p>'}</div>`, 'moments · notes sounding');
}

// ----------------------------------------------------------------------------- moments
function panelMoment(id: string, note?: number) {
  const m = momentById(id) as any;
  if (!m) return panelSong();
  if (CHORD_ROW.has(m.type) && S.model.place.get(id) === 'strip') return panelChord(m);
  if (m.type === 'tune') return panelTune(m, note);
  if (m.type === 'pulse' || m.type === 'walk') return panelRhythm(m);
  if (m.type === 'level') return panelLevel(m);
  if (m.type === 'timbre') return panelSound(m);
  if (m.type === 'key') return panelKey(m);
  let h = crumbs([['Song', 'sel.song'], [`Other · ${esc(m.type)}`, 'noop']]);
  h += head('Moment', esc(m.type), [['At', at(m.at)], ['Shown on', S.model.place.get(id) ?? 'other']]);
  h += sec('Fields', jsonBlock(m), 'read-only here; kept as written');
  return h + diags(id) + atMoment(m.at);
}
function stripOf(id: string) { return S.model.strips.find((s) => s.blocks.some((b) => b.ids.includes(id))); }
function panelChord(m: any) {
  const strip = stripOf(m.id)!;
  const blk = strip.blocks.find((b) => b.ids.includes(m.id))!;
  const ci = strip.blocks.indexOf(blk), prev = strip.blocks[ci - 1];
  const key = keyAtT(m.at), ds = `data-id="${m.id}"`;
  const sym = m.type === 'chord' && m.notes.kind === 'chord' ? m.notes.symbol : null;
  const pk: ChordPick | null = sym ? parsePick(sym) : null;
  const label = blockLabel(m, m.at);
  const [fw, fam] = pk ? feel(pk, key) : ['—', 'away'];
  let h = crumbs([['Song', 'sel.song'], [`${esc(strip.label)} strip · ${at(m.at)}`, 'noop']]);
  h += head('Chord', esc(label), [
    ['Does', pk ? `<i class="sq f-${fam}"></i> ${fw.toUpperCase()}` : esc(m.type)], ['Numeral', pk ? roman(pk, key) : '—'],
    ['At', `${at(m.at)} · ${num(blk.end - blk.at, 2)} s`], ['Plays on', strip.id === 'song' ? (blk.ids.map((x) => esc((momentById(x) as any)?.target?.part ?? 'all')).join(', ')) : esc(strip.label)],
    ['Voicing', `${esc(m.voicing ?? (m.type === 'chord' ? 'even' : '—'))}${m.register ? ' · ' + pName(m.register[0], key) + '–' + pName(m.register[1], key) : ''}`],
  ], `${strip.id === 'song' ? 'SONG' : esc(strip.label.toUpperCase())} ${String(ci + 1).padStart(2, '0')}/${String(strip.blocks.length).padStart(2, '0')}`);
  // the matrix
  const prevPk = prev && (prev.m as any).notes?.kind === 'chord' ? parsePick((prev.m as any).notes.symbol) : null;
  const hints = prevPk ? NEXT[mod(prevPk.root - tonicPc(key), 12)] ?? [] : [];
  const cells = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const t = triadAt(d, key), q = t.q === 'dim' || t.q === 'aug' ? t.q : t.q;
    const cc = { root: t.root, q, bass: null }, [tf, tfam] = feel(cc, key);
    const on = !!pk && pk.root === t.root && pk.q === q && pk.bass == null;
    const nx = hints.slice(0, 3).includes(mod(t.root - tonicPc(key), 12)) && !on;
    return `<button class="cell" data-act="chord.pick" ${ds} data-root="${t.root}" data-q="${q}" aria-pressed="${on}"><span class="rn">${roman(cc, key)}</span><b>${chordName(cc, key)}</b><span class="fn"><i class="sq f-${tfam}"></i>${tf}</span>${nx ? '<span class="nx" title="Often comes next">NEXT</span>' : ''}</button>`;
  }).join('');
  h += sec('Chord matrix', `<div class="matrix">${cells}</div>${LEGEND}`, prevPk ? `NEXT: usual after ${chordName(prevPk, key)}` : 'chords of the key');
  if (pk) {
    const base = pk.q.startsWith('m') && !pk.q.startsWith('maj') ? 'm' : pk.q === 'dim' ? 'dim' : '';
    const st = steps7(key), deg = st.indexOf(mod(pk.root - tonicPc(key), 12));
    const q7 = deg >= 0 ? triadAt(deg, key).q7 : base === 'm' ? 'm7' : '7';
    const vars: [string, string][] = [[base, 'Plain'], [q7, '7th'], [base === 'm' ? 'madd9' : 'add9', 'Add 9'], ['sus2', 'Sus 2'], ['sus4', 'Sus 4'], ['5', '5th']];
    h += sec('Colour', `<div class="seg">${vars.map(([q, l]) => `<button data-act="chord.pick" ${ds} data-root="${pk.root}" data-q="${q}" aria-pressed="${pk.q === q && pk.bass == null}">${l} <small>${chordName({ root: pk.root, q, bass: null }, key)}</small></button>`).join('')}</div>`, `of ${spell(pk.root, key)}`);
  }
  h += sec('Any chord', anyGrid(pk, key, ds), 'squares: in the key');
  // lines per chord
  const cnt = m.count ?? null;
  h += sec('Lines', stepper('chord.count', cnt === null ? 'as before' : plural(cnt, 'line'), ds) + `<div class="seg">${[1, 2, 3, 4, 6].map((n) => `<button data-act="chord.countv" ${ds} data-v="${n}" aria-pressed="${cnt === n}">${n}</button>`).join('')}</div><p class="note">1 is one note. More lines bloom out of it; fewer fold back, merging where they meet.</p>`, 'lines that sound this chord');
  // whole-shape moves
  const shape = m.type === 'shift' ? `moved ${m.by > 0 ? 'up' : 'down'} ${Math.abs(m.by)}` : m.type === 'spread' ? (m.factor < 0 ? 'upside down' : m.factor > 1 ? 'wider' : 'closer') : 'a named chord';
  h += sec('Shape', `<div class="seg"><button data-act="chord.shape" ${ds} data-v="up">Step up</button><button data-act="chord.shape" ${ds} data-v="down">Step down</button><button data-act="chord.shape" ${ds} data-v="wider">Wider</button><button data-act="chord.shape" ${ds} data-v="closer">Closer</button><button data-act="chord.shape" ${ds} data-v="flip">Upside down</button></div>`, `now: ${shape}`);
  // arrive
  const arr = M.arriveOf(m), gl = { ...S.piece.defaults.glide, ...(m.glide ?? {}) } as any;
  let arrive = seg('chord.arrive', [['land', 'Land'], ['float', 'Float'], ['custom', 'Custom']], arr, ds);
  if (arr !== 'float') arrive += rng('chord.glen', 'Length', 0.02, 6, 0.01, gl.length, ds);
  if (arr === 'custom') arrive += rng('chord.stagger', 'Stagger', 0, 3, 0.05, gl.stagger ?? 0, ds) + `<div class="row"><span class="rl">Order</span>${seg('chord.order', [['low-first', 'Low first'], ['high-first', 'High first'], ['center-out', 'Middle out'], ['random', 'Random']], gl.order, ds)}</div>`;
  h += sec('Arrive', arrive, arr === 'land' ? 'lands on the marker' : arr === 'float' ? 'slow, staggered from the marker' : 'starts at the marker');
  h += `<div class="acts"><button class="btn" data-act="chord.hear" ${ds}>▶ Audition</button><button class="btn" data-act="chord.after" ${ds}>+ Chord after</button><button class="btn warn" data-act="chord.remove" ${ds}>Remove <kbd>⌫</kbd></button></div>`;
  return h + diags(m.id) + atMoment(m.at);
}
function anyGrid(pk: ChordPick | null, key: any, ds: string) {
  const fit = new Set<string>();
  for (let d = 0; d < 7; d++) { const t = triadAt(d, key); fit.add(t.root + ':' + t.q); fit.add(t.root + ':' + t.q7); }
  const bk = (r: number) => ([1, 3, 6, 8, 10].includes(r) ? 'bk' : '');
  let h = '<div class="anygrid"><span></span>' + Array.from({ length: 12 }, (_, r) => `<span class="h">${spell(r, key)}</span>`).join('');
  for (const [q, l] of [['', 'Major'], ['m', 'Minor'], ['7', '7th'], ['maj7', 'Maj7'], ['m7', 'm7'], ['sus4', 'Sus4'], ['dim', 'Dim']]) {
    h += `<span class="rl">${l}</span>`;
    for (let r = 0; r < 12; r++) {
      const cc = { root: r, q, bass: null }, [fw, fam] = feel(cc, key), on = !!pk && pk.root === r && pk.q === q;
      h += `<button class="${bk(r)}" data-act="chord.pick" ${ds} data-root="${r}" data-q="${q}" data-keepbass="1" aria-pressed="${on}" title="${chordName(cc, key)} · ${fw.toUpperCase()}${fit.has(r + ':' + q) ? ' · in the key' : ' · outside the key'}">${fit.has(r + ':' + q) ? `<i class="sq f-${fam}"></i>` : ''}</button>`;
    }
  }
  h += '<span class="gap"></span><span class="rl">Bass</span>';
  for (let r = 0; r < 12; r++) {
    const b = pk ? pk.bass ?? pk.root : -1;
    h += `<button class="${bk(r)}" data-act="chord.bass" ${ds} data-v="${r}" aria-pressed="${b === r}" ${pk ? '' : 'disabled'} title="${pk ? (r === pk.root ? 'Root in the bass' : chordName({ ...pk, bass: r }, key)) : 'Pick a chord first'}"></button>`;
  }
  return h + '</div><p class="note">Bass sets the lowest note: lit on the root unless you move it.</p>';
}

// ----------------------------------------------------------------------------- melodies
function noteEditor(m: any, i: number) {
  const notes = M.tuneNotes(m), n = notes[i], key = keyAtT(n.t0), ds = `data-id="${m.id}" data-i="${i}"`;
  const copy = !!m.followsTune;
  let h = sec(`Note ${i + 1} of ${notes.filter((x) => !x.rest).length}`, `<div class="pitch"><button class="btn" data-act="tn.step" ${ds} data-v="-1">−1 step</button><div class="exact big" style="text-align:center">${pName(n.p, key)}</div><button class="btn" data-act="tn.step" ${ds} data-v="1">+1 step</button></div>
    <div class="seg"><button data-act="tn.oct" ${ds} data-v="-1">−1 octave</button><button data-act="tn.oct" ${ds} data-v="1">+1 octave</button>${copy && m.over?.[i] !== undefined ? `<button data-act="tn.reset" ${ds}>Back to ${m.shift}</button>` : ''}</div>`, copy ? `a copy (${m.shift}) · edits stay on this line` : 'steps follow the key');
  if (!copy) {
    const unit = hasTempo() ? beatSec() : 0.5;
    const len = (n.t1 - n.t0) / unit;
    h += sec('Length', seg('tn.len', [[0.5, '½'], [1, '1'], [2, '2'], [3, '3'], [4, '4']].map(([v, l]) => [v, l as string]) as any, [0.5, 1, 2, 3, 4].find((v) => Math.abs(v - len) < 0.02) ?? '', ds) + `<div class="acts"><button class="btn warn" data-act="tn.remove" ${ds}>Remove note</button></div>`, hasTempo() ? 'beats' : '× ½ s');
  }
  return h;
}
function panelTune(m: any, note?: number) {
  const part = singlePart(m.target) ?? '';
  const ch = S.model.channels.find((c) => c.part === part);
  const src = m.followsTune ? (momentById(m.followsTune) as any) : m;
  const notes = M.tuneNotes(src);
  let h = crumbs([['Song', 'sel.song'], [esc(ch?.name ?? ''), 'sel.channel', `data-part="${esc(part)}"`], [m.followsTune ? 'Melody copy' : 'Melody', 'noop']]);
  h += head(m.followsTune ? 'Melody copy' : 'Melody', esc(m.label ?? (m.followsTune ? 'Copy · ' + m.shift : 'Melody')), [
    ['Channel', esc(ch?.name ?? '')], ['At', `${at(m.at)} → ${at(M.tuneEnd(m))}`], ['Notes', String(notes.filter((n) => !n.rest).length)],
    ['Key', m.writtenIn ? `follows the key (written in ${m.writtenIn})` : 'absolute pitches'],
  ]);
  if (note !== undefined && note >= 0 && note < notes.length && !notes[note].rest) h += noteEditor(m, note);
  if (m.followsTune) {
    h += sec('Copy of', `<div class="acts"><button class="btn" data-act="sel.moment" data-id="${src.id}">Edit the melody</button></div>` + seg('tune.copyShift', M.SHIFTS, m.shift, `data-id="${m.id}"`), 'regenerated when the melody changes');
    return h + atMoment(m.at);
  }
  // Plays on: a copy on any other channel (melody channels play it on their line; chord channels on their top line)
  const rows = S.model.channels.filter((c) => !c.drum && c.part !== part).map((c) => {
    const cp = S.piece.moments.find((x: any) => x.followsTune === m.id && singlePart(x.target) === c.part) as any;
    return `<div class="pl"><span class="note">${esc(c.name)}</span>${seg('tune.plays', [['off', 'Off'], ...M.SHIFTS.map(([v, l]) => [v, l.replace('Harmony ', 'Harm. ').replace('Octave ', 'Oct ')] as [string, string])], cp ? cp.shift : 'off', `data-id="${m.id}" data-part="${esc(c.part)}"`)}</div>`;
  }).join('');
  h += sec('Plays on', `<div class="plays">${rows}<div class="pl"><button class="tog" data-act="tune.addLine" data-id="${m.id}" title="A new line that plays this melody, a harmony below">+ Line</button><span class="note">a new ${esc(ch?.name ?? '')} line: harmony below</span></div></div>`, 'copies follow the melody');
  h += sec('Whole melody', `<div class="seg"><button data-act="tune.move" data-id="${m.id}" data-v="-1">← Earlier</button><button data-act="tune.move" data-id="${m.id}" data-v="1">Later →</button><button data-act="tune.tr" data-id="${m.id}" data-v="-1">−1 step</button><button data-act="tune.tr" data-id="${m.id}" data-v="1">+1 step</button></div>` + rng('tune.glide', 'Glide in', 0.01, 0.8, 0.01, m.glide?.length ?? 0.1, `data-id="${m.id}"`) + `<div class="acts"><button class="btn warn" data-act="tune.remove" data-id="${m.id}">Remove melody</button></div>`, 'drag its first note to move it');
  return h + diags(m.id) + atMoment(m.at);
}

// ----------------------------------------------------------------------------- rows
function panelRhythm(m: any) {
  const part = singlePart(m.target) ?? '';
  const ds = `data-id="${m.id}"`;
  const kind = m.type === 'walk' ? 'wander' : m.mode === 'together' ? 'pulse' : 'arp';
  let h = crumbs([['Song', 'sel.song'], [esc(part || 'Lines'), 'sel.channel', `data-part="${esc(part)}"`], ['Rhythm', 'noop']]);
  h += head('Rhythm', regionLabel(m), [['From', at(m.at)], ['To', at(m.until)], ['Channel', esc(part || 'all')]]);
  h += sec('Plays', seg('rh.kind', [['hold', 'Hold'], ['pulse', 'Pulse'], ['arp', 'Arpeggio'], ['wander', 'Wander']], kind, ds), 'the chords under it');
  const unit = hasTempo() ? beatSec() : 1;
  if (m.type === 'pulse') {
    h += sec('Rate', seg('rh.step', [[1, '1'], [0.5, '½'], [1 / 3, '⅓'], [0.25, '¼']].map(([v, l]) => [num((v as number) * unit, 6), l]) as any, num(m.step, 6), ds), hasTempo() ? 'beats per hit' : 'seconds');
    if (kind === 'arp') h += sec('Order', seg('rh.mode', [['up', 'Up'], ['down', 'Down'], ['updown', 'Up-down'], ['random', 'Random'], ['order', 'Custom']], m.mode, ds) + (m.mode === 'order' ? `<div class="seg">${[[1, 2, 3], [1, 3, 2, 3], [1, 2, 3, 4, 3, 2], [3, 1, 2]].map((o) => `<button data-act="rh.order" ${ds} data-v="${o.join(',')}" aria-pressed="${(m.order ?? []).join(',') === o.join(',')}">${o.join(' ')}</button>`).join('')}</div>` : ''), 'which line plays each step');
    h += sec('Accents', `<div class="seg">${[[1], [1, 0.6], [1, 0.5, 0.7, 0.5], [1, 0, 0.6, 0], [1, 0.4, 0.4]].map((pt) => `<button data-act="rh.pattern" ${ds} data-v="${pt.join(',')}" aria-pressed="${m.pattern.join(',') === pt.join(',')}">${pt.map((x) => (x >= 0.9 ? '■' : x > 0 ? '▪' : '·')).join('')}</button>`).join('')}</div>` + rng('rh.decay', 'Decay', 0.03, 1.5, 0.01, m.decay, ds) + rng('rh.floor', 'Floor', 0, 1, 0.01, m.floor, ds), 'loud and soft steps');
  } else {
    h += sec('Wander', rng('rh.density', 'Moves', 0.05, 1, 0.05, m.density, ds) + `<div class="row"><span class="rl">Steps over</span>${seg('rh.over', [['key', 'The key'], ['chord', 'Chord notes']], m.over ?? 'key', ds)}</div>` + `<div class="acts"><button class="btn" data-act="rh.reroll" ${ds}>Re-roll</button></div>`, m.fixed ? 'fixed notes' : 'seeded: re-roll for another walk');
  }
  h += `<div class="acts"><button class="btn warn" data-act="rh.remove" ${ds}>Remove (hold) <kbd>⌫</kbd></button></div>`;
  return h + diags(m.id);
}
function panelLevel(m: any) {
  const part = singlePart(m.target) ?? '';
  const ds = `data-id="${m.id}"`;
  let h = crumbs([['Song', 'sel.song'], [esc(part || 'all'), 'sel.channel', `data-part="${esc(part)}"`], ['Volume', 'noop']]);
  h += head('Volume', `${Math.round(m.gain * 100)}%`, [['At', at(m.at)], ['Over', `${num(m.over)} s`], ['Channels', esc(JSON.stringify(m.target ?? 'all'))]]);
  h += sec('Volume', rng('lv.gain', 'Level', 0, 1.5, 0.01, m.gain, ds) + rng('lv.over', 'Ramp', 0, 12, 0.05, m.over, ds), 'drag its point on the volume line');
  return h + `<div class="acts"><button class="btn warn" data-act="mom.remove" ${ds}>Remove <kbd>⌫</kbd></button></div>`;
}
function panelSound(m: any) {
  const ds = `data-id="${m.id}"`;
  let h = crumbs([['Song', 'sel.song'], ['Sound change', 'noop']]);
  h += head('Sound change', esc(m.preset), [['At', at(m.at)], ['Fade', `${num(m.fade)} s`], ['Channels', esc(JSON.stringify(m.target ?? 'all'))]]);
  h += sec('Sound', `<select class="mini wide" id="snd-p" data-change="snd.preset" ${ds}>${timbreNames().map((t) => `<option ${t === m.preset ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` + rng('snd.fade', 'Fade', 0, 8, 0.05, m.fade, ds));
  return h + `<div class="acts"><button class="btn warn" data-act="mom.remove" ${ds}>Remove <kbd>⌫</kbd></button></div>`;
}
function panelKey(m: any) {
  const ds = `data-id="${m.id}"`, k = m.key;
  let h = crumbs([['Song', 'sel.song'], ['Key change', 'noop']]);
  h += head('Key change', esc(keyName(k)), [['At', at(m.at)]]);
  h += sec('Key note', `<div class="keys">${Array.from({ length: 12 }, (_, i) => `<button class="${[1, 3, 6, 8, 10].includes(i) ? 'bk' : ''}" data-act="key.tonic" ${ds} data-v="${i}" aria-pressed="${i === tonicPc(k)}">${pretty(tonicName(i, k.scale))}</button>`).join('')}</div>`);
  h += sec('Mood', `<div class="modes">${MOODS.map((md) => `<button class="mrow" data-act="key.scale" ${ds} data-v="${md.scale}" aria-pressed="${md.id === moodOfKey(k)}"><i class="led"></i><b>${md.name}</b><span>${md.mode}</span></button>`).join('')}</div>`);
  return h + `<div class="acts"><button class="btn warn" data-act="mom.remove" ${ds}>Remove <kbd>⌫</kbd></button></div>` + atMoment(m.at);
}
function panelSpan(a: number, b: number) {
  let h = crumbs([['Song', 'sel.song'], ['Span', 'noop']]);
  h += head('Span', `${timeLabel(a)} → ${timeLabel(b)}`, [['Length', `${num(b - a)} s`], ['Moments', String(S.piece.moments.filter((m) => m.at >= a - 1e-6 && m.at < b - 1e-6).length)]]);
  h += `<div class="acts"><button class="btn" data-act="span.repeat">Repeat <kbd>⌘D</kbd></button><button class="btn" data-act="span.copy">Copy <kbd>⌘C</kbd></button><button class="btn" data-act="span.paste">Paste <kbd>⌘V</kbd></button><button class="btn warn" data-act="span.delete">Delete <kbd>⌫</kbd></button></div><p class="note">A span carries every moment that starts in it: chords on every strip, melodies, rhythm, volume and drum bars.</p>`;
  return h;
}
function panelBeat(s: { strip: string; a: number; b: number }) {
  const part = s.strip.slice(5), d = (S.piece as any).drums?.[part];
  if (!d) return panelSong();
  const pid = d.bars[s.a] ?? null;
  const same = pid ? d.bars.map((x: any, i: number) => (x === pid ? i + 1 : 0)).filter(Boolean) : [];
  const ds = `data-part="${esc(part)}"`;
  let h = crumbs([['Song', 'sel.song'], [esc(part), 'sel.channel', ds], [`Beat · bar ${s.a + 1}${s.b > s.a ? '–' + (s.b + 1) : ''}`, 'noop']]);
  h += head('Beat', pid ? `${pid} · ${esc(d.patterns[pid].name)}` : 'Nothing', [['Bars', s.b > s.a ? `${s.a + 1}–${s.b + 1}` : String(s.a + 1)], ['Shared by', pid ? `bars ${same.join(', ')}` : '—']]);
  h += sec('Pattern', seg('beat.use', [['', 'None'], ...Object.entries<any>(d.patterns).map(([k, v]) => [k, `${k} · ${esc(v.name)}`] as [string, string])], pid ?? '', ds) + `<div class="acts"><button class="btn" data-act="beat.own" ${ds}>Make ${s.b > s.a ? 'these bars' : 'this bar'} its own</button>${Object.keys(M.BEATS).map((b) => `<button class="btn" data-act="beat.preset" ${ds} data-v="${esc(b)}">${esc(b)}</button>`).join('')}</div>`, 'bars that share a pattern change together');
  if (pid) {
    const pat = d.patterns[pid];
    const vs = S.piece.voices.filter((v) => v.part === part);
    h += `<div class="row"><label for="pat-name">Name</label><input class="inline-in" id="pat-name" data-change="beat.name" ${ds} data-v="${pid}" value="${esc(pat.name)}" spellcheck="false"></div>`;
    h += sec('Hits', vs.map((v) => `<div class="seqrow"><span class="rl">${esc(v.name ?? v.id)}</span><div class="seq">${(pat.rows[v.id] ?? Array(16).fill(0)).map((x: number, i: number) => `<button data-act="beat.cell" ${ds} data-voice="${v.id}" data-i="${i}" aria-pressed="${x > 0}" aria-label="${esc(v.name ?? '')} step ${i + 1}"></button>`).join('')}</div></div>`).join(''), '16 steps a bar');
  }
  return h;
}

// ----------------------------------------------------------------------------- actions
export function select(sel: Sel) {
  S.sel = sel;
  if (sel?.kind === 'channel') S.focusPart = sel.part;
  if (sel?.kind === 'moment' || sel?.kind === 'note') {
    const m = momentById(sel.id);
    const part = m ? singlePart(m.target) : null;
    if (part !== null) S.focusPart = part;
  }
  for (const h of S.hooks) h();
}
function num0(el: HTMLElement, k: string) { return Number(el.dataset[k]); }
export function onAct(el: HTMLElement, value?: string) {
  const act = el.dataset.act ?? el.dataset.exact ?? el.dataset.change;
  if (!act) return;
  const id = el.dataset.id ?? '';
  const m = id ? (momentById(id) as any) : null;
  const v = value ?? el.dataset.v ?? (el as HTMLInputElement).value;
  const part = el.dataset.part ?? '';
  const voices = () => S.piece.voices.filter((x) => (x.part ?? '') === part);
  const P = S.piece as any;
  switch (act) {
    case 'noop': return;
    case 'sel.song': return select(null);
    case 'sel.channel': return select({ kind: 'channel', part });
    case 'sel.moment': return select({ kind: 'moment', id });
    // song
    case 'song.title': change('Rename', () => (P.meta.title = String(v))); return;
    case 'song.mood': change('Mood', () => (P.key = { ...P.key, scale: v })); return;
    case 'song.tonic': change('Key note', () => (P.key = { ...P.key, tonic: tonicName(Number(v), P.key.scale) })); return;
    case 'song.bpm': change('Tempo', () => (P.view.gridBpm = clamp(Math.round(Number(v)), 30, 240))); return;
    case 'song.tempo': change('Tempo', () => { if (v === 'on') { P.view.gridBpm = P.view.gridBpm ?? 90; P.view.meter = P.view.meter ?? 4; } else delete P.view.gridBpm; }); return;
    case 'song.len': change('Length', () => (P.end = { ...P.end, at: Math.max(hasTempo() ? barSec() : 1, songEnd() + Number(v) * (hasTempo() ? barSec() : 2)) })); return;
    case 'song.lenx': change('Length', () => (P.end = { ...P.end, at: Math.max(0.5, Number(v) * (hasTempo() ? barSec() : 1)) })); return;
    // channel
    case 'ch.name': change('Rename channel', () => {
      const name = String(v).trim();
      if (!name || P.voices.some((x: any) => x.part === name)) return;
      for (const x of P.voices) if ((x.part ?? '') === part) x.part = name;
      const fix = (t: any) => { if (t?.part === part) t.part = name; if (t?.parts) t.parts = t.parts.map((q: string) => (q === part ? name : q)); if (t?.exceptParts) t.exceptParts = t.exceptParts.map((q: string) => (q === part ? name : q)); };
      for (const mm of P.moments) fix(mm.target);
      if (P.drums?.[part]) { P.drums[name] = P.drums[part]; delete P.drums[part]; for (const mm of P.moments) if (mm.beatGen === part) mm.beatGen = name; }
    }, { kind: 'channel', part: String(v).trim() }); return;
    case 'ch.lines': change('Lines', () => {
      const vs = voices();
      if (Number(v) > 0) M.ensureVoices(part, vs.length + 1);
      else if (vs.length > 1) P.voices.splice(P.voices.indexOf(vs[vs.length - 1]), 1);
    }); return;
    case 'ch.timbre': change('Sound', () => voices().forEach((x) => (x.timbre = String(v)))); return;
    case 'ch.gain': change('Level', () => voices().forEach((x) => (x.gain = Number(v)))); return;
    case 'ch.pan': change('Pan', () => voices().forEach((x) => (x.pan = Number(v)))); return;
    case 'ch.reverb': change('Reverb', () => voices().forEach((x) => (x.sends = { ...x.sends, reverb: Number(v) }))); return;
    case 'ch.lo': change('Range', () => voices().forEach((x) => (x.range = [Math.min(Number(v), x.range[1] - 5), x.range[1]]))); return;
    case 'ch.hi': change('Range', () => voices().forEach((x) => (x.range = [x.range[0], Math.max(Number(v), x.range[0] + 5)]))); return;
    case 'ch.own': change('Chords from', () => setChordsFrom(part, String(v))); return;
    case 'ch.draw': S.drawPart = part; S.tool = 'draw'; for (const h of S.hooks) h(); return;
    case 'ch.remove': change('Remove channel', () => {
      const ids = new Set(voices().map((x) => x.id));
      P.voices = P.voices.filter((x: any) => !ids.has(x.id));
      P.moments = P.moments.filter((mm: any) => singlePart(mm.target) !== part || (mm.songChord && false));
      if (P.drums) delete P.drums[part];
    }, null); return;
    // chords
    case 'chord.pick': {
      const root = num0(el, 'root'), q = el.dataset.q ?? '';
      const old = m?.notes?.kind === 'chord' ? parsePick(m.notes.symbol) : null;
      const bass = el.dataset.keepbass && old?.bass != null ? old.bass : null;
      const sym = symbolOf({ root, q, bass }, keyAtT(m.at));
      change('Chord', () => M.pickChord(id, sym));
      hear.chord(id);
      return;
    }
    case 'chord.bass': {
      const old = m?.notes?.kind === 'chord' ? parsePick(m.notes.symbol) : null;
      if (!old) return;
      change('Bass', () => M.pickChord(id, symbolOf({ ...old, bass: Number(v) === old.root ? null : Number(v) }, keyAtT(m.at))));
      hear.chord(id);
      return;
    }
    case 'chord.count': change('Lines', () => M.setCount(id, Math.max(1, (m.count ?? linesAt(m)) + Number(v)))); hear.chord(id); return;
    case 'chord.countv': change('Lines', () => M.setCount(id, Number(v))); hear.chord(id); return;
    case 'chord.shape': change('Shape', () => {
      const cur = m.type;
      if (v === 'up' || v === 'down') M.setShape(id, { kind: 'moved', by: (v === 'up' ? 1 : -1) * (cur === 'shift' ? Math.abs(m.by) + (Math.sign(m.by) === (v === 'up' ? 1 : -1) ? 1 : -1) || 1 : 1) });
      else M.setShape(id, { kind: 'spread', factor: v === 'wider' ? 1.5 : v === 'closer' ? 0.67 : -1 });
    }); hear.chord(id); return;
    case 'chord.arrive': change('Arrive', () => M.setArrive(id, v as any)); return;
    case 'chord.glen': change('Glide', () => M.setGlide(id, 'length', clamp(Number(v), 0.01, 6))); return;
    case 'chord.stagger': change('Stagger', () => M.setGlide(id, 'stagger', clamp(Number(v), 0, 3))); return;
    case 'chord.order': change('Order', () => M.setGlide(id, 'order', v)); return;
    case 'chord.hear': hear.chord(id, true); return;
    case 'chord.after': {
      const strip = stripOf(id)!;
      const b = strip.blocks.find((x) => x.ids.includes(id))!;
      const len = hasTempo() ? barSec() : Math.max(1, b.end - b.at);
      const t = strip.blocks[strip.blocks.indexOf(b) + 1] ? b.end : b.end;
      let nid = '';
      change('Add chord', () => {
        if (t + 0.01 >= songEnd()) P.end = { ...P.end, at: t + len };
        nid = M.addChordBlock(strip.id, t, M.nextSymbolAfter(m.notes?.symbol ?? null, t));
      });
      if (nid) select({ kind: 'moment', id: nid });
      return;
    }
    case 'chord.remove': {
      const strip = stripOf(id);
      const b = strip?.blocks.find((x) => x.ids.includes(id));
      const prev = strip && b ? strip.blocks[strip.blocks.indexOf(b) - 1] : undefined;
      change('Remove chord', () => M.deleteBlock(id), prev ? { kind: 'moment', id: prev.ids[0] } : null);
      return;
    }
    case 'note.fewer': change('One line fewer', () => M.chordLineFewer(id), { kind: 'moment', id }); hear.chord(id); return;
    // melodies
    case 'tn.step': case 'tn.oct': {
      const i = num0(el, 'i');
      change('Note', () => editTuneNote(m, i, (p, t) => (act === 'tn.oct' ? p + 12 * Number(v) : M.stepInKey(p, Number(v), t))));
      const nn = M.tuneNotes(momentById(id)!)[i];
      hear.pitch(nn.p, singlePart(m.target) ?? '');
      return;
    }
    case 'tn.reset': change('Back to harmony', () => { delete m.over[num0(el, 'i')]; }); return;
    case 'tn.len': change('Length', () => { const i = num0(el, 'i'), unit = hasTempo() ? beatSec() : 0.5; const tl = M.timelineOf(m); const n = M.tuneNotes(m).filter((x) => !x.rest).findIndex((x) => x.i === i); if (n >= 0) { tl[n].len = Number(v) * unit; for (let j = n + 1; j < tl.length; j++) tl[j].t0 = Math.max(tl[j].t0, tl[j - 1].t0 + tl[j - 1].len); M.setTuneTimeline(m, tl); } }); return;
    case 'tn.remove': change('Remove note', () => { const i = num0(el, 'i'); const tl = M.timelineOf(m); const n = M.tuneNotes(m).filter((x) => !x.rest).findIndex((x) => x.i === i); tl.splice(n, 1); if (tl.length) M.setTuneTimeline(m, tl); else P.moments.splice(P.moments.indexOf(m), 1); }, { kind: 'moment', id }); return;
    case 'tune.plays': change('Plays on', () => {
      const i = P.moments.findIndex((x: any) => x.followsTune === id && singlePart(x.target) === part);
      if (v === 'off') { if (i >= 0) P.moments.splice(i, 1); return; }
      if (i >= 0) { P.moments[i].shift = v; delete P.moments[i].over; return; }
      const c: any = { id: newIdSafe(), type: 'tune', at: m.at, target: { part }, notes: [], followsTune: id, shift: v };
      if (!S.piece.voices.some((x: any) => (x.part ?? '') === part && x.melody)) c.line = 'high';
      P.moments.splice(P.moments.indexOf(m) + 1, 0, c);
    }); return;
    case 'tune.addLine': change('Add a line', () => {
      const part0 = singlePart(m.target) ?? '';
      let name = part0 + ' 2', k = 3;
      while (P.voices.some((x: any) => x.part === name)) name = `${part0} ${k++}`;
      const v0 = P.voices.find((x: any) => (x.part ?? '') === part0);
      P.voices.splice(P.voices.indexOf(v0) + 1, 0, { ...JSON.parse(JSON.stringify(v0)), id: M.uniqueVoiceId(), part: name, melody: true, name: undefined });
      P.moments.splice(P.moments.indexOf(m) + 1, 0, { id: newIdSafe(), type: 'tune', at: m.at, target: { part: name }, notes: [], followsTune: id, shift: 'below' });
    }); return;
    case 'tune.copyShift': change('Copy', () => { m.shift = v; delete m.over; }); return;
    case 'tune.move': change('Move melody', () => (m.at = Math.max(0, m.at + Number(v) * (hasTempo() ? beatSec() : 0.5)))); return;
    case 'tune.tr': change('Move melody', () => { const t = m.at; m.notes = m.notes.map((n: any) => (n.rest ? n : { ...n, pitch: M.stepInKey(n.pitch, Number(v), t) })); }); return;
    case 'tune.glide': change('Glide in', () => (m.glide = { stagger: 0, jitter: 0, ...m.glide, length: Number(v) })); return;
    case 'tune.remove': change('Remove melody', () => (P.moments = P.moments.filter((x: any) => x.id !== id && x.followsTune !== id)), null); return;
    // rhythm
    case 'rh.kind': { let nm: any = m; change('Rhythm', () => (nm = M.setRhythmKind(m, v as any))); select(nm ? { kind: 'moment', id: nm.id } : null); return; }
    case 'rh.step': change('Rate', () => (m.step = Number(v))); return;
    case 'rh.mode': change('Order', () => { m.mode = v; if (v === 'order' && !m.order) m.order = [1, 2, 3]; }); return;
    case 'rh.order': change('Order', () => (m.order = String(v).split(',').map(Number))); return;
    case 'rh.pattern': change('Accents', () => (m.pattern = String(v).split(',').map(Number))); return;
    case 'rh.decay': change('Decay', () => (m.decay = Number(v))); return;
    case 'rh.floor': change('Floor', () => (m.floor = Number(v))); return;
    case 'rh.density': change('Moves', () => (m.density = Number(v))); return;
    case 'rh.over': change('Steps over', () => (m.over = v)); return;
    case 'rh.reroll': change('Re-roll', () => (m.seed = Math.floor(Math.random() * 2 ** 31))); return;
    case 'rh.remove': case 'mom.remove': change('Remove', () => P.moments.splice(P.moments.indexOf(m), 1), null); return;
    // levels, sounds, keys
    case 'lv.gain': change('Volume', () => (m.gain = clamp(Number(v), 0, 1.5))); return;
    case 'lv.over': change('Ramp', () => (m.over = Math.max(0, Number(v)))); return;
    case 'snd.preset': change('Sound', () => (m.preset = String(v))); return;
    case 'snd.fade': change('Fade', () => (m.fade = Math.max(0, Number(v)))); return;
    case 'key.add': { let nid = ''; change('Key change', () => { const k = keyAtT(S.t); nid = newIdSafe(); P.moments.push({ id: nid, type: 'key', at: S.t, key: { tonic: tonicName(tonicPc(k) + 5, k.scale), scale: k.scale } }); }); if (nid) select({ kind: 'moment', id: nid }); return; }
    case 'snd.add': { let nid = ''; change('Sound change', () => { nid = newIdSafe(); const cur = voices()[0]?.timbre; P.moments.push({ id: nid, type: 'timbre', at: S.t, target: { part }, preset: cur === 'bell' ? 'glass' : 'bell', fade: 1 }); }); if (nid) select({ kind: 'moment', id: nid }); return; }
    case 'key.tonic': change('Key', () => (m.key = { ...m.key, tonic: tonicName(Number(v), m.key.scale) })); return;
    case 'key.scale': change('Key', () => (m.key = { ...m.key, scale: v })); return;
    // drums
    case 'beat.use': case 'beat.own': case 'beat.preset': case 'beat.cell': case 'beat.name': beatAct(act, el, String(v)); return;
  }
  spanAct(act);
}
function linesAt(m: any) {
  const part = singlePart(m.target);
  return S.compiled.voices.filter((vv, i) => (part === null || (S.piece.voices[i].part ?? '') === part) && vv.lives.some((l) => l.born <= m.at + 0.3 && (l.died === undefined || l.died > m.at + 0.3))).length || 1;
}
function newIdSafe() { const used = new Set(S.piece.moments.map((x) => x.id)); let s = ''; do s = Math.random().toString(36).slice(2, 8).padEnd(6, '0'); while (used.has(s)); return s; }
/** Edit one note of a tune; on a copy the edit stays on that line (`over`). */
export function editTuneNote(m: any, i: number, f: (p: number, t: number) => number) {
  const notes = M.tuneNotes(m);
  const n = notes[i];
  if (!n || n.rest) return;
  if (m.followsTune) { m.over = { ...m.over, [i]: f(n.p, n.t0) }; return; }
  const tr = n.p - m.notes[i].pitch;
  m.notes[i] = { ...m.notes[i], pitch: f(n.p, n.t0) - tr };
  delete m.fit;
}
function setChordsFrom(part: string, how: string) {
  const P = S.piece as any;
  const own = P.moments.filter((x: any) => CHORD_ROW.has(x.type) && singlePart(x.target) === part && !x.songChord);
  const mine = P.moments.filter((x: any) => x.songChord && singlePart(x.target) === part);
  if (how === 'own') {
    if (own.length) return;
    for (const x of mine) delete x.songChord; // the song's chords become this channel's own
    if (!mine.length) P.moments.push(M.chordMoment(0, part, M.nextSymbolAfter(null, 0), Math.min(M.poolOf(part), 4)));
    for (const v of P.voices) if ((v.part ?? '') === part) delete v.melody;
  } else if (how === 'song') {
    P.moments = P.moments.filter((x: any) => !own.includes(x));
    for (const v of P.voices) if ((v.part ?? '') === part) delete v.melody;
    const song = S.model.strips.find((s) => s.id === 'song');
    for (const b of song?.blocks ?? []) {
      const gid = (b.m as any).songChord, sym = (b.m as any).notes?.symbol;
      if (!gid || !sym) continue;
      P.moments.push(M.chordMoment(b.at, part, sym, Math.min(M.poolOf(part), 4), gid));
    }
  } else {
    P.moments = P.moments.filter((x: any) => !own.includes(x) && !mine.includes(x));
    for (const v of P.voices) if ((v.part ?? '') === part) v.melody = true;
  }
}
function beatAct(act: string, el: HTMLElement, v: string) {
  const part = el.dataset.part!;
  const s = S.sel as any;
  const d = (S.piece as any).drums?.[part];
  if (!d || !s) return;
  const bars = Array.from({ length: s.b - s.a + 1 }, (_, i) => s.a + i);
  const pid = d.bars[s.a];
  if (act === 'beat.use') change('Beat', (p: any) => bars.forEach((b) => (p.drums[part].bars[b] = v || null)));
  if (act === 'beat.own') change('Own beat', (p: any) => {
    const dd = p.drums[part];
    const id = String.fromCharCode(65 + Object.keys(dd.patterns).length);
    const base = pid ? dd.patterns[pid] : { name: 'Beat', rows: {} };
    dd.patterns[id] = { name: `${base.name} ${Object.keys(dd.patterns).length + 1}`, rows: JSON.parse(JSON.stringify(base.rows)) };
    bars.forEach((b) => (dd.bars[b] = id));
  });
  if (act === 'beat.preset' && pid) change('Beat', (p: any) => {
    const vs = p.voices.filter((x: any) => x.part === part);
    vs.forEach((x: any, j: number) => (p.drums[part].patterns[pid].rows[x.id] = Array.from({ length: 16 }, (_, i) => ((M.BEATS[v][j] ?? []).includes(i) ? [0.9, 0.8, 0.45][j] ?? 0.6 : 0))));
  });
  if (act === 'beat.cell' && pid) {
    const vid = el.dataset.voice!, i = Number(el.dataset.i);
    change('Hit', (p: any) => { const r = (p.drums[part].patterns[pid].rows[vid] ??= Array(16).fill(0)); r[i] = r[i] > 0 ? 0 : 0.8; });
    hear.drum(vid);
  }
  if (act === 'beat.name' && pid) change('Name', (p: any) => (p.drums[part].patterns[el.dataset.v!].name = v));
}
export const SPAN: { clip: any[] | null; len: number } = { clip: null, len: 0 };
export function spanAct(act: string) {
  const s = S.sel;
  if (!s || s.kind !== 'span') return;
  const { a, b } = s, len = b - a;
  const inSpan = (m: Moment) => m.at >= a - 1e-6 && m.at < b - 1e-6 && !(m as any).beatGen && !(m as any).followsTune;
  const P = S.piece as any;
  const shiftAfter = (t: number, d: number) => {
    for (const m of P.moments) {
      if ((m as any).beatGen) continue;
      if (m.at >= t - 1e-6) m.at += d;
      if (typeof m.until === 'number' && m.until > t + 1e-6) m.until += d;
    }
    if (P.end?.at !== undefined) P.end.at = Math.max(0.5, P.end.at + d);
    for (const dd of Object.values<any>(P.drums ?? {})) {
      if (!hasTempo()) continue;
      const ba = Math.round(t / barSec()), n = Math.round(d / barSec());
      if (n > 0) dd.bars.splice(ba, 0, ...Array(n).fill(null)); else if (n < 0) dd.bars.splice(ba + n, -n);
    }
  };
  const paste = (clip: any[], t: number) => {
    const idmap = new Map<string, string>();
    for (const c of clip) {
      const m = JSON.parse(JSON.stringify(c));
      const nid = newIdSafe(); idmap.set(m.id, nid); m.id = nid; m.at = t + c.__off;
      if (typeof m.until === 'number') m.until = m.at + c.__len;
      delete m.__off; delete m.__len; delete m.seed;
      P.moments.push(m);
    }
    for (const m of P.moments) if (m.songChord && idmap.size) { /* keep group ids: re-key per paste */ }
    const gmap = new Map<string, string>();
    for (const id of idmap.values()) { const m = P.moments.find((x: any) => x.id === id); if (m?.songChord) { if (!gmap.has(m.songChord)) gmap.set(m.songChord, newIdSafe()); m.songChord = gmap.get(m.songChord); } }
  };
  const takeClip = () => P.moments.filter(inSpan).map((m: any) => ({ ...JSON.parse(JSON.stringify(m)), __off: m.at - a, __len: typeof m.until === 'number' ? Math.min(m.until, b) - m.at : 0 }));
  const drumBars = () => Object.fromEntries(Object.entries<any>(P.drums ?? {}).map(([k, dd]) => [k, dd.bars.slice(Math.round(a / (barSec() || 1)), Math.round(b / (barSec() || 1)))]));
  if (act === 'span.copy') { SPAN.clip = takeClip(); SPAN.len = len; (SPAN as any).drums = drumBars(); return; }
  if (act === 'span.repeat') change('Repeat', () => {
    const clip = takeClip(), db = drumBars();
    shiftAfter(b, len); paste(clip, b);
    for (const [k, bars] of Object.entries<any>(db)) bars.forEach((x: any, i: number) => (P.drums[k].bars[Math.round(b / barSec()) + i] = x));
  }, { kind: 'span', a: b, b: b + len });
  if (act === 'span.paste' && SPAN.clip) change('Paste', () => {
    P.moments = P.moments.filter((m: any) => !inSpan(m));
    if (SPAN.len > len) shiftAfter(b, SPAN.len - len);
    paste(SPAN.clip!, a);
    for (const [k, bars] of Object.entries<any>((SPAN as any).drums ?? {})) if (P.drums?.[k]) bars.forEach((x: any, i: number) => (P.drums[k].bars[Math.round(a / barSec()) + i] = x));
  });
  if (act === 'span.delete') change('Delete span', () => {
    P.moments = P.moments.filter((m: any) => !inSpan(m));
    for (const m of P.moments) if (typeof m.until === 'number' && m.at < a && m.until > a) m.until = Math.max(a, m.until - Math.min(len, m.until - a));
    shiftAfter(b, -len);
  }, null);
}
