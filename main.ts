// Fastest Log Secret Redactor: mask API keys, emails and card numbers.
//
// Semantics are exactly the brief's three JavaScript regex replacements, in
// order: keys, then emails on the result, then cards on that result. The
// email pass is hand-written because the email regex is by far the slowest
// of the three on log text (its local-part class matches almost everywhere,
// so the engine tries and fails at most positions); anchoring on '@' with
// indexOf and scanning the local part backwards / the domain forwards
// reproduces the regex's leftmost-match behaviour in one linear pass:
//   - for a given '@', the leftmost match using it starts at the beginning
//     of the maximal local-part run ending just before the '@' (clamped to
//     the resume point after the previous match), and if the domain fails
//     no shorter local part can succeed either, since the domain part does
//     not depend on where the local part starts;
//   - the domain part [A-Za-z0-9.-]+\.[A-Za-z]{2,} is greedy, so it uses
//     the latest dot in the maximal domain run that has at least two
//     letters after it (and at least one domain character before it), and
//     ends after the maximal run of letters following that dot.
// The key pattern writes its character class as [-\w], which is the same
// set as [A-Za-z0-9_-].
//
// The input is valid UTF-8 and every character the patterns name is ASCII,
// so the file is processed as latin1: each byte becomes one code unit,
// bytes >= 0x80 are non-word characters just as the non-ASCII characters
// they encode are, and writing back as latin1 reproduces every untouched
// byte exactly (CR LF, a missing final line end, multi-byte characters).
import fs from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir).find((f) => f.endsWith('.in'));
const outName = name.slice(0, -3) + '.out';

let text = fs.readFileSync(inDir + '/' + name, 'latin1');

// Fast path: the key regex can only match where a literal prefix occurs,
// and indexOf's native scan beats the regex engine on key-free logs.
if (
  text.includes('sk_') ||
  text.includes('pk_') ||
  text.includes('mfk_')
) {
  text = text.replace(/(?:sk|pk|mfk)_[-\w]{12,}/g, '[KEY]');
}

// Email pass: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g -> [EMAIL]
{
  const n = text.length;
  let parts = null;
  let last = 0; // resume point: output before here is settled
  let pos = 0; // search for the next '@' from here
  for (;;) {
    const at = text.indexOf('@', pos);
    if (at < 0) break;
    // Start of the maximal local-part run ending at `at`, not before `last`.
    let s = at;
    while (s > last) {
      const c = text.charCodeAt(s - 1);
      if (
        (c >= 97 && c <= 122) || // a-z
        (c >= 65 && c <= 90) || // A-Z
        (c >= 48 && c <= 57) || // 0-9
        c === 46 || // .
        c === 95 || // _
        c === 37 || // %
        c === 43 || // +
        c === 45 // -
      ) {
        s--;
      } else {
        break;
      }
    }
    if (s < at) {
      // Maximal domain run starting just after the '@'.
      let r = at + 1;
      while (r < n) {
        const c = text.charCodeAt(r);
        if (
          (c >= 97 && c <= 122) ||
          (c >= 65 && c <= 90) ||
          (c >= 48 && c <= 57) ||
          c === 46 || // .
          c === 45 // -
        ) {
          r++;
        } else {
          break;
        }
      }
      // Latest dot with >= 1 domain char before it and >= 2 letters after.
      let end = -1;
      for (let d = r - 1; d > at + 1; d--) {
        if (text.charCodeAt(d) === 46 && d + 2 < r) {
          const c1 = text.charCodeAt(d + 1);
          const c2 = text.charCodeAt(d + 2);
          if (
            ((c1 >= 97 && c1 <= 122) || (c1 >= 65 && c1 <= 90)) &&
            ((c2 >= 97 && c2 <= 122) || (c2 >= 65 && c2 <= 90))
          ) {
            end = d + 3;
            while (end < r) {
              const c = text.charCodeAt(end);
              if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90)) end++;
              else break;
            }
            break;
          }
        }
      }
      if (end > 0) {
        (parts ??= []).push(text.slice(last, s), '[EMAIL]');
        last = end;
        pos = end;
        continue;
      }
    }
    pos = at + 1;
  }
  if (parts !== null) {
    parts.push(text.slice(last));
    text = parts.join('');
  }
}

// Same fast path for cards: no digit, no possible match.
if (/\d/.test(text)) {
  text = text.replace(/\b(?:\d{4}[- ]?){3}\d{4}\b/g, '[CARD]');
}

fs.writeFileSync(outDir + '/' + outName, text, 'latin1');
