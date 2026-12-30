// Words kept out of nicknames and group names. A basic net, not a full one: the
// private page can hide or rename whatever gets through. Written in ROT13, so
// that opening this file doesn't mean reading them.
const words = (text) => text.replace(/[a-z]/g, (l) => String.fromCharCode(((l.charCodeAt(0) - 84) % 26) + 97)).split(' ');

// Never part of an ordinary name, so blocked wherever they turn up.
const ANYWHERE = words(
  'shpx phag avttre avttn snttbg jrgonpx genaal juber ovgpu onfgneq uvgyre jnaxre nffubyr nefrubyr ' +
  'qvpxurnq pbpxfhpx wvmm oybjwbo chffl puvyqzbyrfg cnrqbcuvyr crqbcuvyr ohyyfuvg fuvgurnq');
// Found inside real names and words, so blocked only when standing alone.
const ALONE = new Set(words(
  'fuvg fuvgf fuvggl cbea cbeab encvfg xvxr xvxrf snt sntf fcvp fcvpf puvax puvaxf tbbx tbbxf pbba ' +
  'pbbaf encr phz pbpx pbpxf qvpx qvpxf gvg gvgf fyhg fyhgf gjng gjngf cnxv cnxvf anmv anmvf xxx ergneq ' +
  'ergneqf nany nahf cravf intvan nff nefr cevpx cevpxf'));

const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
const letters = (text) => text.normalize('NFKD').toLowerCase().replace(/[013457]/g, (d) => DIGITS[d]).replace(/[^\p{L}\p{N} ]/gu, '');

export function blocked(name) {
  const text = letters(name);
  const joined = text.replaceAll(' ', '').replace('scunthorpe', '');
  return ANYWHERE.some((w) => joined.includes(w)) || ALONE.has(joined) || text.split(' ').some((w) => ALONE.has(w));
}
